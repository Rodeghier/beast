export const PERFORMANCE_METRICS = {
  energy: { title: "Modeled site energy", unit: "MMBtu" },
  cost: { title: "Estimated utility cost", unit: "USD" },
  co2e: { title: "CO₂e emissions", unit: "metric tons CO₂e" },
};

export type PerformanceMetric = keyof typeof PERFORMANCE_METRICS;

export const PERFORMANCE_COLORS = ["#2878a1", "#b56b32", "#6d55a1", "#24816c", "#b54869"];
export const PERFORMANCE_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
