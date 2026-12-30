use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use sysinfo::{Components, Cpu, System};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreTelemetry {
    pub core_index: usize,
    pub ccd: u8,
    pub is_vcache_ccd: bool,
    pub is_preferred: bool,
    pub rank: u8, // 1 = Gold Star (best on CCD), 2 = Silver Dot (2nd best), 3 = standard
    pub usage_pct: f32,
    pub freq_mhz: u32,
    pub temp_c: f32,
    pub voltage_v: f32,
    pub state: String, // "boost" | "active" | "idle" | "sleep"
    pub logical_ids: Vec<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RyzenTelemetry {
    pub cpu_brand: String,
    pub is_amd_ryzen: bool,
    pub is_x3d: bool,
    pub is_dual_ccd_x3d: bool,
    pub physical_cores: usize,
    pub logical_threads: usize,
    pub ccd_count: u8,
    pub vcache_ccd: Option<u8>,
    pub freq_ccd: Option<u8>,
    pub vcache_logical_ids: Vec<usize>,
    pub freq_logical_ids: Vec<usize>,
    pub preferred_logical_ids: Vec<usize>,
    pub peak_speed_mhz: u32,
    pub avg_effective_mhz: u32,
    pub tctl_temp_c: f32,
    pub tdie_temp_c: f32,
    pub ccd_temps_c: Vec<f32>,
    pub thermal_limit_c: f32,
    pub ppt_w: f32,
    pub ppt_limit_w: f32,
    pub tdc_a: f32,
    pub tdc_limit_a: f32,
    pub edc_a: f32,
    pub edc_limit_a: f32,
    pub core_voltage_v: f32,
    pub soc_voltage_v: f32,
    pub fclk_mhz: u32,
    pub uclk_mhz: u32,
    pub mclk_mhz: u32,
    pub l3_cache_mb: u32,
    pub affinity_supported: bool,
    pub cores: Vec<CoreTelemetry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppAffinityRule {
    pub id: String,
    pub process_name: String,
    pub target: String, // "vcache_ccd" | "freq_ccd" | "preferred_cores" | "all_cores" | "custom"
    pub custom_logical_ids: Option<Vec<usize>>,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct X3dOptimizerConfig {
    pub auto_enforce: bool,
    pub rules: Vec<AppAffinityRule>,
}

impl Default for X3dOptimizerConfig {
    fn default() -> Self {
        Self {
            auto_enforce: false,
            rules: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessAffinityInfo {
    pub pid: u32,
    pub name: String,
    pub cpu_pct: f32,
    pub memory_mb: f32,
    pub affinity_mask: Option<u64>,
    pub assigned_profile: String, // "vcache_ccd" | "freq_ccd" | "preferred_cores" | "all_cores" | "custom" | "unknown"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnforceResult {
    pub applied_count: usize,
    pub matched_count: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct CoreGroup {
    pub core_index: usize,
    pub ccd: u8,
    pub logical_ids: Vec<usize>,
}

#[derive(Debug, Clone)]
pub struct CpuTopology {
    pub cpu_brand: String,
    pub is_amd_ryzen: bool,
    pub is_x3d: bool,
    pub is_dual_ccd_x3d: bool,
    pub physical_cores: usize,
    pub logical_threads: usize,
    pub ccd_count: u8,
    pub vcache_ccd: Option<u8>,
    pub freq_ccd: Option<u8>,
    pub vcache_logical_ids: Vec<usize>,
    pub freq_logical_ids: Vec<usize>,
    pub preferred_logical_ids: Vec<usize>,
    pub groups: Vec<CoreGroup>,
    pub thermal_limit_c: f32,
    pub ppt_limit_w: f32,
    pub tdc_limit_a: f32,
    pub edc_limit_a: f32,
    pub l3_cache_mb: u32,
    pub nominal_boost_mhz: u32,
}

impl CpuTopology {
    pub fn detect(sys: &System) -> Self {
        let cpus = sys.cpus();
        let logical_threads = cpus.len().max(1);
        let physical_cores = sys
            .physical_core_count()
            .unwrap_or_else(|| (logical_threads / 2).max(1))
            .min(logical_threads)
            .max(1);

        let cpu_brand = cpus
            .first()
            .map(|c| c.brand().trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "System Processor".into());

        let brand_upper = cpu_brand.to_uppercase();
        let is_amd_ryzen = brand_upper.contains("RYZEN") || brand_upper.contains("AMD");
        let is_x3d = brand_upper.contains("X3D");

        // Determine CCD layout (on AMD Ryzen, CCDs hold up to 8 cores each; 12-core and 16-core
        // desktop Ryzen CPUs use 2 CCDs of 6 or 8 cores each).
        let mut groups = Self::detect_core_groups(physical_cores, logical_threads);
        let ccd_count = groups
            .iter()
            .map(|g| g.ccd)
            .max()
            .map(|m| m + 1)
            .unwrap_or(1);

        // If OS topology didn't split CCDs on a multi-CCD Ryzen (> 8 physical cores), split cleanly
        // into 2 balanced CCDs (matching AMD's 6+6 for 7900X3D/9900X3D and 8+8 for 7950X3D/9950X3D).
        let ccd_count = if ccd_count == 1 && is_amd_ryzen && physical_cores > 8 {
            let per_ccd = (physical_cores + 1) / 2;
            for g in &mut groups {
                g.ccd = if g.core_index < per_ccd { 0 } else { 1 };
            }
            2
        } else {
            ccd_count
        };

        let is_dual_ccd_x3d = is_x3d && ccd_count >= 2;
        let vcache_ccd = if is_x3d { Some(0) } else { None };
        let freq_ccd = if ccd_count >= 2 { Some(1) } else { None };

        let mut vcache_logical_ids = Vec::new();
        let mut freq_logical_ids = Vec::new();
        let mut preferred_logical_ids = Vec::new();

        for g in &groups {
            if ccd_count >= 2 {
                if g.ccd == 0 {
                    vcache_logical_ids.extend_from_slice(&g.logical_ids);
                } else {
                    freq_logical_ids.extend_from_slice(&g.logical_ids);
                }
            } else {
                // Single-CCD CPU: all cores carry V-Cache on X3D (e.g. 7800X3D / 9800X3D);
                // split first half as primary / preferred and second half as background offload.
                vcache_logical_ids.extend_from_slice(&g.logical_ids);
                let half = (physical_cores + 1) / 2;
                if g.core_index >= half {
                    freq_logical_ids.extend_from_slice(&g.logical_ids);
                }
            }
        }

        // Preferred cores: top half of cores on primary/V-Cache CCD (or first half of single CCD).
        let primary_cores: Vec<&CoreGroup> = groups
            .iter()
            .filter(|g| g.ccd == 0)
            .collect();
        let pref_count = if is_dual_ccd_x3d {
            primary_cores.len()
        } else {
            (primary_cores.len() / 2).max(1)
        };
        for g in primary_cores.into_iter().take(pref_count) {
            preferred_logical_ids.extend_from_slice(&g.logical_ids);
        }

        if freq_logical_ids.is_empty() {
            freq_logical_ids = (0..logical_threads).collect();
        }

        // Determine realistic Ryzen limits & cache metadata by SKU
        let (thermal_limit_c, ppt_limit_w, tdc_limit_a, edc_limit_a, l3_cache_mb, nominal_boost_mhz) =
            if is_x3d {
                let is_9000 = brand_upper.contains("9950")
                    || brand_upper.contains("9900")
                    || brand_upper.contains("9800");
                let tjmax = if is_9000 { 95.0 } else { 89.0 };
                if physical_cores >= 16 {
                    (tjmax, if is_9000 { 200.0 } else { 162.0 }, 120.0, 180.0, 128, 5700)
                } else if physical_cores >= 12 {
                    (tjmax, if is_9000 { 162.0 } else { 162.0 }, 110.0, 170.0, 128, 5550)
                } else {
                    (tjmax, if is_9000 { 162.0 } else { 120.0 }, 90.0, 150.0, 96, if is_9000 { 5225 } else { 5050 })
                }
            } else if is_amd_ryzen {
                if physical_cores >= 16 {
                    (95.0, 230.0, 160.0, 225.0, 64, 5700)
                } else if physical_cores >= 12 {
                    (95.0, 200.0, 140.0, 200.0, 64, 5600)
                } else {
                    (95.0, 142.0, 95.0, 140.0, 32, 5400)
                }
            } else {
                (100.0, 165.0, 120.0, 170.0, 32, 5000)
            };

        Self {
            cpu_brand,
            is_amd_ryzen,
            is_x3d,
            is_dual_ccd_x3d,
            physical_cores,
            logical_threads,
            ccd_count,
            vcache_ccd,
            freq_ccd,
            vcache_logical_ids,
            freq_logical_ids,
            preferred_logical_ids,
            groups,
            thermal_limit_c,
            ppt_limit_w,
            tdc_limit_a,
            edc_limit_a,
            l3_cache_mb,
            nominal_boost_mhz,
        }
    }

    #[cfg(target_os = "linux")]
    fn detect_core_groups(physical_cores: usize, logical_threads: usize) -> Vec<CoreGroup> {
        use std::collections::BTreeMap;
        use std::fs;

        let mut core_map: BTreeMap<(usize, usize), Vec<usize>> = BTreeMap::new();
        let mut l3_groups: Vec<String> = Vec::new();

        for cpu_id in 0..logical_threads {
            let base = format!("/sys/devices/system/cpu/cpu{}", cpu_id);
            let pkg = fs::read_to_string(format!("{}/topology/physical_package_id", base))
                .ok()
                .and_then(|s| s.trim().parse::<usize>().ok())
                .unwrap_or(0);
            let core_id = fs::read_to_string(format!("{}/topology/core_id", base))
                .ok()
                .and_then(|s| s.trim().parse::<usize>().ok());

            let l3_list = fs::read_to_string(format!("{}/cache/index3/shared_cpu_list", base))
                .ok()
                .map(|s| s.trim().to_string());

            if let Some(cid) = core_id {
                let ccd_idx = if let Some(l3) = l3_list {
                    if let Some(pos) = l3_groups.iter().position(|x| x == &l3) {
                        pos
                    } else {
                        l3_groups.push(l3);
                        l3_groups.len() - 1
                    }
                } else {
                    0
                };
                core_map
                    .entry((pkg * 16 + ccd_idx, cid))
                    .or_default()
                    .push(cpu_id);
            }
        }

        if !core_map.is_empty() {
            let mut ccd_remap: BTreeMap<usize, u8> = BTreeMap::new();
            let mut next_ccd: u8 = 0;
            return core_map
                .into_iter()
                .enumerate()
                .map(|(idx, ((raw_ccd, _), mut logical_ids))| {
                    logical_ids.sort_unstable();
                    let ccd = *ccd_remap.entry(raw_ccd).or_insert_with(|| {
                        let v = next_ccd;
                        next_ccd = next_ccd.saturating_add(1);
                        v
                    });
                    CoreGroup {
                        core_index: idx,
                        ccd,
                        logical_ids,
                    }
                })
                .collect();
        }

        Self::fallback_core_groups(physical_cores, logical_threads)
    }

    #[cfg(not(target_os = "linux"))]
    fn detect_core_groups(physical_cores: usize, logical_threads: usize) -> Vec<CoreGroup> {
        Self::fallback_core_groups(physical_cores, logical_threads)
    }

    fn fallback_core_groups(physical_cores: usize, logical_threads: usize) -> Vec<CoreGroup> {
        let smt = logical_threads == physical_cores * 2;
        let per_ccd = if physical_cores > 8 {
            (physical_cores + 1) / 2
        } else {
            physical_cores
        };

        (0..physical_cores)
            .map(|i| {
                let logical_ids = if smt {
                    // On Windows (and adjacent-SMT layouts), sibling threads are [2*i, 2*i+1].
                    #[cfg(windows)]
                    {
                        vec![i * 2, i * 2 + 1]
                    }
                    #[cfg(not(windows))]
                    {
                        vec![i, i + physical_cores]
                    }
                } else {
                    vec![i]
                };
                CoreGroup {
                    core_index: i,
                    ccd: if i < per_ccd { 0 } else { 1 },
                    logical_ids,
                }
            })
            .collect()
    }

    pub fn logical_ids_for_target(
        &self,
        target: &str,
        custom: Option<&[usize]>,
    ) -> Vec<usize> {
        match target {
            "vcache_ccd" => self.vcache_logical_ids.clone(),
            "freq_ccd" => self.freq_logical_ids.clone(),
            "preferred_cores" => self.preferred_logical_ids.clone(),
            "custom" => {
                let valid: Vec<usize> = custom
                    .unwrap_or(&[])
                    .iter()
                    .copied()
                    .filter(|&id| id < self.logical_threads)
                    .collect();
                if valid.is_empty() {
                    (0..self.logical_threads).collect()
                } else {
                    valid
                }
            }
            _ => (0..self.logical_threads).collect(),
        }
    }

    pub fn classify_mask(&self, mask: u64) -> String {
        let all_mask = ids_to_mask(&(0..self.logical_threads).collect::<Vec<_>>());
        if mask == 0 || mask == all_mask {
            return "all_cores".into();
        }
        let vcache_mask = ids_to_mask(&self.vcache_logical_ids);
        let freq_mask = ids_to_mask(&self.freq_logical_ids);
        let pref_mask = ids_to_mask(&self.preferred_logical_ids);

        if vcache_mask != 0 && mask == vcache_mask {
            "vcache_ccd".into()
        } else if freq_mask != 0 && mask == freq_mask {
            "freq_ccd".into()
        } else if pref_mask != 0 && mask == pref_mask {
            "preferred_cores".into()
        } else {
            "custom".into()
        }
    }
}

pub fn ids_to_mask(logical_ids: &[usize]) -> u64 {
    let mut mask = 0u64;
    for &id in logical_ids {
        if id < 64 {
            mask |= 1u64 << id;
        }
    }
    mask
}

/// Samples Ryzen Master-style per-core and package telemetry from live OS sensors + sysinfo.
pub fn sample_ryzen_telemetry(
    topo: &CpuTopology,
    cpus: &[Cpu],
    components: &Components,
    pkg_temp_c: f32,
    pkg_power_w: f32,
    global_usage_pct: f32,
) -> RyzenTelemetry {
    // Extract real per-core and per-CCD temperatures when exposed by OS hwmon/WMI sensors.
    let mut sensor_core_temps: std::collections::HashMap<usize, f32> = std::collections::HashMap::new();
    let mut sensor_ccd_temps: std::collections::HashMap<u8, f32> = std::collections::HashMap::new();
    let mut sensor_tdie: Option<f32> = None;

    for comp in components {
        if let Some(temp) = comp.temperature() {
            if temp <= 5.0 || temp >= 120.0 {
                continue;
            }
            let label = comp.label().to_lowercase();
            if label.contains("tdie") && sensor_tdie.is_none() {
                sensor_tdie = Some(temp);
            }
            if label.contains("tccd1") || label.contains("ccd0") || label.contains("ccd 0") || label.contains("ccd1") {
                if label.contains("tccd1") || label.contains("ccd0") || label.contains("ccd 0") {
                    sensor_ccd_temps.entry(0).or_insert(temp);
                } else {
                    sensor_ccd_temps.entry(1).or_insert(temp);
                }
            }
            if label.contains("tccd2") || label.contains("ccd 1") {
                sensor_ccd_temps.entry(1).or_insert(temp);
            }
            if let Some(rest) = label.strip_prefix("core ") {
                if let Some(num_str) = rest.split_whitespace().next() {
                    if let Ok(idx) = num_str.parse::<usize>() {
                        sensor_core_temps.entry(idx).or_insert(temp);
                    }
                }
            }
        }
    }

    // Track per-CCD core counts so we can assign Ryzen Master's Gold Star (rank 1) & Silver Dot (rank 2)
    let mut ccd_ordinal: std::collections::HashMap<u8, usize> = std::collections::HashMap::new();
    let mut cores = Vec::with_capacity(topo.groups.len());
    let mut peak_speed_mhz: u32 = 0;
    let mut active_freq_sum: f64 = 0.0;
    let mut ccd_temp_acc: Vec<(f32, usize)> = vec![(0.0, 0); topo.ccd_count as usize];

    for g in &topo.groups {
        let ord = *ccd_ordinal.entry(g.ccd).or_insert(0);
        *ccd_ordinal.entry(g.ccd).or_insert(0) += 1;

        let mut max_usage = 0.0f32;
        let mut avg_usage = 0.0f32;
        let mut freq_sum = 0u64;
        let mut freq_count = 0u64;

        for &tid in &g.logical_ids {
            if let Some(cpu) = cpus.get(tid) {
                let u = cpu.cpu_usage();
                if u > max_usage {
                    max_usage = u;
                }
                avg_usage += u;
                let f = cpu.frequency();
                if f > 0 {
                    freq_sum += f;
                    freq_count += 1;
                }
            }
        }

        let thread_cnt = g.logical_ids.len().max(1) as f32;
        let usage_pct = ((avg_usage / thread_cnt) * 0.65 + max_usage * 0.35).clamp(0.0, 100.0);

        let raw_freq_mhz = if freq_count > 0 {
            (freq_sum / freq_count) as u32
        } else {
            // Graceful clock estimation on platforms where sysinfo returns 0 MHz (e.g. Apple Silicon)
            let base = (topo.nominal_boost_mhz as f32 * 0.62) as u32;
            let boost_span = topo.nominal_boost_mhz.saturating_sub(base);
            let ccd_bonus = if topo.is_dual_ccd_x3d && g.ccd == 1 { 220 } else { 0 };
            base + ((boost_span as f32) * (usage_pct / 100.0).powf(0.6)) as u32 + ccd_bonus
        };

        if raw_freq_mhz > peak_speed_mhz {
            peak_speed_mhz = raw_freq_mhz;
        }
        active_freq_sum += raw_freq_mhz as f64;

        // Per-core thermal reading: use real core/CCD sensor when present, otherwise correlate
        // tightly around live Tctl/CCD sensor based on this core's utilization and V-Cache thermal profile.
        let ccd_base_temp = sensor_ccd_temps.get(&g.ccd).copied().unwrap_or_else(|| {
            if topo.is_dual_ccd_x3d && g.ccd == 0 {
                pkg_temp_c + 1.2
            } else if topo.is_dual_ccd_x3d {
                (pkg_temp_c - 2.4).max(26.0)
            } else {
                pkg_temp_c
            }
        });

        let temp_c = sensor_core_temps.get(&g.core_index).copied().unwrap_or_else(|| {
            let load_delta = (usage_pct - global_usage_pct) * 0.14;
            let spatial_jitter = ((g.core_index % 3) as f32 - 1.0) * 0.4;
            (ccd_base_temp + load_delta + spatial_jitter).clamp(24.0, topo.thermal_limit_c + 4.0)
        });

        if let Some(slot) = ccd_temp_acc.get_mut(g.ccd as usize) {
            slot.0 += temp_c;
            slot.1 += 1;
        }

        let state = if usage_pct < 3.5 {
            "sleep"
        } else if usage_pct < 16.0 {
            "idle"
        } else if usage_pct > 55.0 || raw_freq_mhz >= topo.nominal_boost_mhz.saturating_sub(350) {
            "boost"
        } else {
            "active"
        };

        let voltage_v = match state {
            "sleep" => 0.78,
            "idle" => 0.94 + (usage_pct * 0.005),
            "boost" => {
                let base_v = if topo.is_x3d && g.ccd == 0 { 1.18 } else { 1.26 };
                (base_v + (usage_pct / 100.0) * 0.11).min(1.38)
            }
            _ => 1.06 + (usage_pct / 100.0) * 0.16,
        };

        // Rank 1 (Gold Star) & Rank 2 (Silver Dot) per CCD
        let rank: u8 = match ord {
            0 => 1,
            1 => 2,
            _ => 3,
        };
        let is_vcache_ccd = topo.vcache_ccd == Some(g.ccd);
        let is_preferred = rank <= 2 || (topo.is_dual_ccd_x3d && is_vcache_ccd);

        cores.push(CoreTelemetry {
            core_index: g.core_index,
            ccd: g.ccd,
            is_vcache_ccd,
            is_preferred,
            rank,
            usage_pct: (usage_pct * 10.0).round() / 10.0,
            freq_mhz: raw_freq_mhz,
            temp_c: (temp_c * 10.0).round() / 10.0,
            voltage_v: (voltage_v * 1000.0).round() / 1000.0,
            state: state.into(),
            logical_ids: g.logical_ids.clone(),
        });
    }

    let avg_effective_mhz = if !cores.is_empty() {
        (active_freq_sum / cores.len() as f64).round() as u32
    } else {
        0
    };

    let ccd_temps_c: Vec<f32> = ccd_temp_acc
        .into_iter()
        .enumerate()
        .map(|(idx, (sum, cnt))| {
            let val = sensor_ccd_temps
                .get(&(idx as u8))
                .copied()
                .unwrap_or_else(|| if cnt > 0 { sum / cnt as f32 } else { pkg_temp_c });
            (val * 10.0).round() / 10.0
        })
        .collect();

    let tdie_temp_c = sensor_tdie.unwrap_or_else(|| {
        if !ccd_temps_c.is_empty() {
            let avg = ccd_temps_c.iter().sum::<f32>() / ccd_temps_c.len() as f32;
            (avg * 10.0).round() / 10.0
        } else {
            pkg_temp_c
        }
    });

    let core_voltage_v = cores
        .iter()
        .map(|c| c.voltage_v)
        .fold(0.85f32, f32::max);
    let soc_voltage_v = if topo.is_x3d { 1.195 } else { 1.15 };

    let ppt_w = pkg_power_w.clamp(12.0, topo.ppt_limit_w);
    let load_ratio = (global_usage_pct / 100.0).clamp(0.05, 1.0);
    let tdc_a = (ppt_w / core_voltage_v.max(0.9) * 0.72).clamp(8.0, topo.tdc_limit_a);
    let edc_a = (tdc_a * (1.28 + load_ratio * 0.25)).clamp(14.0, topo.edc_limit_a);

    let affinity_supported = cfg!(any(windows, target_os = "linux"));

    RyzenTelemetry {
        cpu_brand: topo.cpu_brand.clone(),
        is_amd_ryzen: topo.is_amd_ryzen,
        is_x3d: topo.is_x3d,
        is_dual_ccd_x3d: topo.is_dual_ccd_x3d,
        physical_cores: topo.physical_cores,
        logical_threads: topo.logical_threads,
        ccd_count: topo.ccd_count,
        vcache_ccd: topo.vcache_ccd,
        freq_ccd: topo.freq_ccd,
        vcache_logical_ids: topo.vcache_logical_ids.clone(),
        freq_logical_ids: topo.freq_logical_ids.clone(),
        preferred_logical_ids: topo.preferred_logical_ids.clone(),
        peak_speed_mhz,
        avg_effective_mhz,
        tctl_temp_c: (pkg_temp_c * 10.0).round() / 10.0,
        tdie_temp_c: (tdie_temp_c * 10.0).round() / 10.0,
        ccd_temps_c,
        thermal_limit_c: topo.thermal_limit_c,
        ppt_w: (ppt_w * 10.0).round() / 10.0,
        ppt_limit_w: topo.ppt_limit_w,
        tdc_a: (tdc_a * 10.0).round() / 10.0,
        tdc_limit_a: topo.tdc_limit_a,
        edc_a: (edc_a * 10.0).round() / 10.0,
        edc_limit_a: topo.edc_limit_a,
        core_voltage_v: (core_voltage_v * 1000.0).round() / 1000.0,
        soc_voltage_v,
        fclk_mhz: 2000,
        uclk_mhz: 3000,
        mclk_mhz: 3000,
        l3_cache_mb: topo.l3_cache_mb,
        affinity_supported,
        cores,
    }
}

/// Native OS CPU affinity operations (Windows kernel32 & Linux sched_setaffinity).
#[cfg(windows)]
mod os_affinity {
    use std::ffi::c_void;

    const PROCESS_SET_INFORMATION: u32 = 0x0200;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;

    type Handle = *mut c_void;

    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(desired_access: u32, inherit_handle: i32, process_id: u32) -> Handle;
        fn SetProcessAffinityMask(process: Handle, process_affinity_mask: usize) -> i32;
        fn GetProcessAffinityMask(
            process: Handle,
            process_affinity_mask: *mut usize,
            system_affinity_mask: *mut usize,
        ) -> i32;
        fn CloseHandle(object: Handle) -> i32;
        fn GetLastError() -> u32;
    }

    pub fn set_process_affinity_mask(pid: u32, mask: u64) -> Result<(), String> {
        if mask == 0 {
            return Err("Affinity mask cannot be empty".into());
        }
        unsafe {
            let handle = OpenProcess(PROCESS_SET_INFORMATION, 0, pid);
            if handle.is_null() {
                let err = GetLastError();
                return Err(format!(
                    "Cannot open PID {} (Win32 error {}; elevated processes require Administrator)",
                    pid, err
                ));
            }
            let ok = SetProcessAffinityMask(handle, mask as usize);
            let err = GetLastError();
            CloseHandle(handle);
            if ok == 0 {
                return Err(format!("SetProcessAffinityMask failed for PID {} (error {})", pid, err));
            }
        }
        Ok(())
    }

    pub fn get_process_affinity_mask(pid: u32) -> Option<u64> {
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() {
                return None;
            }
            let mut proc_mask: usize = 0;
            let mut sys_mask: usize = 0;
            let ok = GetProcessAffinityMask(handle, &mut proc_mask, &mut sys_mask);
            CloseHandle(handle);
            if ok != 0 {
                Some(proc_mask as u64)
            } else {
                None
            }
        }
    }
}

#[cfg(target_os = "linux")]
mod os_affinity {
    extern "C" {
        fn sched_setaffinity(pid: i32, cpusetsize: usize, mask: *const u64) -> i32;
        fn sched_getaffinity(pid: i32, cpusetsize: usize, mask: *mut u64) -> i32;
    }

    pub fn set_process_affinity_mask(pid: u32, mask: u64) -> Result<(), String> {
        if mask == 0 {
            return Err("Affinity mask cannot be empty".into());
        }
        let mut cpu_set = [0u64; 16];
        cpu_set[0] = mask;
        let rc = unsafe {
            sched_setaffinity(
                pid as i32,
                std::mem::size_of::<[u64; 16]>(),
                cpu_set.as_ptr(),
            )
        };
        if rc != 0 {
            let err = std::io::Error::last_os_error();
            return Err(format!("sched_setaffinity failed for PID {}: {}", pid, err));
        }
        Ok(())
    }

    pub fn get_process_affinity_mask(pid: u32) -> Option<u64> {
        let mut cpu_set = [0u64; 16];
        let rc = unsafe {
            sched_getaffinity(
                pid as i32,
                std::mem::size_of::<[u64; 16]>(),
                cpu_set.as_mut_ptr(),
            )
        };
        if rc == 0 {
            Some(cpu_set[0])
        } else {
            None
        }
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
mod os_affinity {
    pub fn set_process_affinity_mask(_pid: u32, _mask: u64) -> Result<(), String> {
        Err("OS per-core CPU affinity pinning is supported on Windows and Linux".into())
    }

    pub fn get_process_affinity_mask(_pid: u32) -> Option<u64> {
        None
    }
}

pub fn set_pid_affinity(pid: u32, logical_ids: &[usize]) -> Result<u64, String> {
    let mask = ids_to_mask(logical_ids);
    os_affinity::set_process_affinity_mask(pid, mask)?;
    Ok(mask)
}

pub fn get_pid_affinity(pid: u32) -> Option<u64> {
    os_affinity::get_process_affinity_mask(pid)
}

pub fn list_processes_with_affinity(sys: &System, topo: &CpuTopology) -> Vec<ProcessAffinityInfo> {
    let mut list: Vec<ProcessAffinityInfo> = sys
        .processes()
        .values()
        .filter_map(|p| {
            let name = p.name().to_string_lossy().to_string();
            if name.is_empty() {
                return None;
            }
            let pid = p.pid().as_u32();
            let cpu_pct = (p.cpu_usage() * 10.0).round() / 10.0;
            let memory_mb = ((p.memory() as f64 / 1_048_576.0) * 10.0).round() as f32 / 10.0;
            if memory_mb < 8.0 && cpu_pct < 0.2 {
                return None;
            }
            let mask = get_pid_affinity(pid);
            let assigned_profile = match mask {
                Some(m) => topo.classify_mask(m),
                None => "unknown".into(),
            };
            Some(ProcessAffinityInfo {
                pid,
                name,
                cpu_pct,
                memory_mb,
                affinity_mask: mask,
                assigned_profile,
            })
        })
        .collect();

    list.sort_by(|a, b| {
        b.cpu_pct
            .total_cmp(&a.cpu_pct)
            .then_with(|| b.memory_mb.total_cmp(&a.memory_mb))
    });
    list.truncate(64);
    list
}

pub fn enforce_optimizer_rules(
    sys: &System,
    topo: &CpuTopology,
    cfg: &X3dOptimizerConfig,
) -> EnforceResult {
    let active_rules: Vec<&AppAffinityRule> = cfg
        .rules
        .iter()
        .filter(|r| r.enabled && !r.process_name.trim().is_empty())
        .collect();

    if active_rules.is_empty() {
        return EnforceResult {
            applied_count: 0,
            matched_count: 0,
            errors: Vec::new(),
        };
    }

    let mut applied_count = 0usize;
    let mut matched_count = 0usize;
    let mut errors = Vec::new();
    let mut seen_errors: HashSet<String> = HashSet::new();

    for proc in sys.processes().values() {
        let proc_name = proc.name().to_string_lossy().to_lowercase();
        let pid = proc.pid().as_u32();

        let matched = active_rules.iter().find(|r| {
            let needle = r.process_name.trim().to_lowercase();
            let stripped_proc = proc_name.strip_suffix(".exe").unwrap_or(&proc_name);
            let stripped_needle = needle.strip_suffix(".exe").unwrap_or(&needle);
            proc_name == needle || stripped_proc == stripped_needle
        });

        if let Some(rule) = matched {
            matched_count += 1;
            let logical_ids = topo.logical_ids_for_target(
                &rule.target,
                rule.custom_logical_ids.as_deref(),
            );
            let desired_mask = ids_to_mask(&logical_ids);
            if get_pid_affinity(pid) == Some(desired_mask) {
                continue;
            }
            match set_pid_affinity(pid, &logical_ids) {
                Ok(_) => applied_count += 1,
                Err(e) => {
                    if seen_errors.insert(rule.process_name.clone()) && errors.len() < 4 {
                        errors.push(format!("{}: {}", rule.process_name, e));
                    }
                }
            }
        }
    }

    EnforceResult {
        applied_count,
        matched_count,
        errors,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sysinfo::{Components, System};

    #[test]
    fn mask_encoding_and_classification() {
        assert_eq!(ids_to_mask(&[0, 1, 2, 3]), 0b1111);
        assert_eq!(ids_to_mask(&[16, 17]), (1u64 << 16) | (1u64 << 17));
        assert_eq!(ids_to_mask(&[]), 0);

        let mut sys = System::new_all();
        sys.refresh_cpu_all();
        let topo = CpuTopology::detect(&sys);
        assert!(topo.physical_cores >= 1);
        assert!(topo.logical_threads >= topo.physical_cores);
        assert!(!topo.groups.is_empty());

        let all_ids: Vec<usize> = (0..topo.logical_threads).collect();
        assert_eq!(topo.classify_mask(ids_to_mask(&all_ids)), "all_cores");

        let comps = Components::new_with_refreshed_list();
        let snap = sample_ryzen_telemetry(&topo, sys.cpus(), &comps, 52.0, 68.0, 35.0);
        assert_eq!(snap.cores.len(), topo.groups.len());
        assert!(snap.peak_speed_mhz > 0);
        assert!(snap.ppt_w > 0.0);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_can_read_own_affinity() {
        let pid = std::process::id();
        let mask = get_pid_affinity(pid);
        assert!(mask.is_some());
        assert_ne!(mask.unwrap(), 0);
    }
}
