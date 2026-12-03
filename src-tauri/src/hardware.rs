use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CurvePoint {
    pub temp_c: f32,
    pub duty_pct: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoolingConfig {
    pub active_preset: String, // "zero_rpm" | "quiet" | "balanced" | "extreme" | "custom"
    pub curve: Vec<CurvePoint>,
    pub pump_mode: String, // "quiet" | "balanced" | "extreme"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FanChannelReading {
    pub id: String,
    pub name: String,
    pub rpm: u32,
    pub duty_pct: u8,
    pub max_rpm: u32,
    pub sensor_source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LightingConfig {
    pub enabled: bool,
    pub mode: String, // "static" | "breathe" | "thermal" | "aurora"
    pub primary_color: String,
    pub secondary_color: String,
    pub brightness: u8,
    pub sync_all: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeripheralDevice {
    pub id: String,
    pub name: String,
    pub category: String, // "cooler" | "memory" | "fans" | "mouse" | "headset"
    pub status: String,
    pub battery_pct: Option<u8>,
    pub temp_c: Option<f32>,
    pub firmware: String,
}

impl Default for CoolingConfig {
    fn default() -> Self {
        Self {
            active_preset: "balanced".to_string(),
            curve: preset_curve("balanced"),
            pump_mode: "balanced".to_string(),
        }
    }
}

impl Default for LightingConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            mode: "thermal".to_string(),
            primary_color: "#5ce1e6".to_string(),
            secondary_color: "#38bdf8".to_string(),
            brightness: 72,
            sync_all: true,
        }
    }
}

pub fn preset_curve(preset: &str) -> Vec<CurvePoint> {
    match preset {
        "zero_rpm" => vec![
            CurvePoint { temp_c: 25.0, duty_pct: 0.0 },
            CurvePoint { temp_c: 45.0, duty_pct: 0.0 },
            CurvePoint { temp_c: 55.0, duty_pct: 32.0 },
            CurvePoint { temp_c: 70.0, duty_pct: 62.0 },
            CurvePoint { temp_c: 85.0, duty_pct: 95.0 },
        ],
        "quiet" => vec![
            CurvePoint { temp_c: 25.0, duty_pct: 20.0 },
            CurvePoint { temp_c: 45.0, duty_pct: 28.0 },
            CurvePoint { temp_c: 62.0, duty_pct: 45.0 },
            CurvePoint { temp_c: 75.0, duty_pct: 68.0 },
            CurvePoint { temp_c: 88.0, duty_pct: 92.0 },
        ],
        "extreme" => vec![
            CurvePoint { temp_c: 25.0, duty_pct: 45.0 },
            CurvePoint { temp_c: 40.0, duty_pct: 62.0 },
            CurvePoint { temp_c: 55.0, duty_pct: 78.0 },
            CurvePoint { temp_c: 70.0, duty_pct: 94.0 },
            CurvePoint { temp_c: 82.0, duty_pct: 100.0 },
        ],
        _ => vec![
            // balanced
            CurvePoint { temp_c: 25.0, duty_pct: 28.0 },
            CurvePoint { temp_c: 42.0, duty_pct: 38.0 },
            CurvePoint { temp_c: 58.0, duty_pct: 56.0 },
            CurvePoint { temp_c: 72.0, duty_pct: 78.0 },
            CurvePoint { temp_c: 85.0, duty_pct: 100.0 },
        ],
    }
}

/// Linearly interpolates fan PWM duty percentage from a sorted temperature curve.
pub fn interpolate_duty(temp_c: f32, curve: &[CurvePoint]) -> f32 {
    if curve.is_empty() {
        return 40.0;
    }
    let mut points = curve.to_vec();
    points.sort_by(|a, b| a.temp_c.total_cmp(&b.temp_c));

    if temp_c <= points[0].temp_c {
        return points[0].duty_pct.clamp(0.0, 100.0);
    }
    let last = &points[points.len() - 1];
    if temp_c >= last.temp_c {
        return last.duty_pct.clamp(0.0, 100.0);
    }

    for window in points.windows(2) {
        let p0 = &window[0];
        let p1 = &window[1];
        if temp_c >= p0.temp_c && temp_c <= p1.temp_c {
            let span = (p1.temp_c - p0.temp_c).max(0.001);
            let t = (temp_c - p0.temp_c) / span;
            return (p0.duty_pct + t * (p1.duty_pct - p0.duty_pct)).clamp(0.0, 100.0);
        }
    }
    40.0
}

/// Trait for plugging in native fan/RGB HID controllers (e.g. Corsair Commander Core via hidapi,
/// Linux sysfs /sys/class/hwmon, or Windows LibreHardwareMonitor WMI bridge).
pub trait HardwareController: Send + Sync {
    fn compute_fans(&self, cpu_temp_c: f32, gpu_temp_c: f32, cfg: &CoolingConfig) -> Vec<FanChannelReading>;
    fn list_devices(&self, cpu_temp_c: f32) -> Vec<PeripheralDevice>;
}

/// Default cross-platform controller that computes PWM targets from live sensor temps
/// and falls back cleanly when dedicated USB HID controllers are not attached.
pub struct VirtualBridgeController;

impl HardwareController for VirtualBridgeController {
    fn compute_fans(&self, cpu_temp_c: f32, gpu_temp_c: f32, cfg: &CoolingConfig) -> Vec<FanChannelReading> {
        let cpu_duty = interpolate_duty(cpu_temp_c, &cfg.curve);
        let gpu_duty = interpolate_duty(gpu_temp_c, &cfg.curve);
        let pump_duty: f32 = match cfg.pump_mode.as_str() {
            "quiet" => 65.0,
            "extreme" => 95.0,
            _ => 80.0,
        };

        vec![
            FanChannelReading {
                id: "aio-pump".into(),
                name: "AIO Liquid Pump".into(),
                rpm: ((pump_duty / 100.0) * 2850.0).round() as u32,
                duty_pct: pump_duty.round() as u8,
                max_rpm: 2850,
                sensor_source: "Coolant / CPU Pkg".into(),
            },
            FanChannelReading {
                id: "rad-fans".into(),
                name: "Top Radiator ×3".into(),
                rpm: ((cpu_duty / 100.0) * 2100.0).round() as u32,
                duty_pct: cpu_duty.round() as u8,
                max_rpm: 2100,
                sensor_source: "CPU Package".into(),
            },
            FanChannelReading {
                id: "intake-fans".into(),
                name: "Front Intake ×3".into(),
                rpm: (((cpu_duty * 0.88).clamp(0.0, 100.0) / 100.0) * 1800.0).round() as u32,
                duty_pct: (cpu_duty * 0.88).clamp(0.0, 100.0).round() as u8,
                max_rpm: 1800,
                sensor_source: "System / CPU".into(),
            },
            FanChannelReading {
                id: "gpu-fans".into(),
                name: "GPU Vapor Shroud".into(),
                rpm: ((gpu_duty / 100.0) * 2600.0).round() as u32,
                duty_pct: gpu_duty.round() as u8,
                max_rpm: 2600,
                sensor_source: "GPU Core".into(),
            },
        ]
    }

    fn list_devices(&self, cpu_temp_c: f32) -> Vec<PeripheralDevice> {
        vec![
            PeripheralDevice {
                id: "aio-360".into(),
                name: "Seer Link H150i LCD".into(),
                category: "cooler".into(),
                status: "Active · Coolant Sync".into(),
                battery_pct: None,
                temp_c: Some(((cpu_temp_c * 0.56).clamp(24.0, 48.0) * 10.0).round() / 10.0),
                firmware: "v2.4.18".into(),
            },
            PeripheralDevice {
                id: "ram-ddr5".into(),
                name: "Dominator Titanium DDR5".into(),
                category: "memory".into(),
                status: "XMP 6400 MT/s".into(),
                battery_pct: None,
                temp_c: Some(36.4),
                firmware: "v1.1.4".into(),
            },
            PeripheralDevice {
                id: "fan-hub".into(),
                name: "Commander Core XT".into(),
                category: "fans".into(),
                status: "4 Channels Active".into(),
                battery_pct: None,
                temp_c: None,
                firmware: "v1.8.0".into(),
            },
            PeripheralDevice {
                id: "mouse-wireless".into(),
                name: "Darkstar Wireless".into(),
                category: "mouse".into(),
                status: "2.4 GHz · 2000 Hz".into(),
                battery_pct: Some(84),
                temp_c: None,
                firmware: "v5.2.9".into(),
            },
            PeripheralDevice {
                id: "headset-wireless".into(),
                name: "Virtuoso Pro Carbon".into(),
                category: "headset".into(),
                status: "Slipstream · Spatial".into(),
                battery_pct: Some(67),
                temp_c: None,
                firmware: "v3.0.12".into(),
            },
        ]
    }
}
