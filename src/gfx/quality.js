// Graphics presets. Light counts and shadow types are read at start-up;
// everything else applies live.
export const QUALITY = {
  low: { texScale: 0.5, caveStep: 0.85, envSize: 64, label: 'Low', pixelRatio: 0.75, shadows: false, shadowSize: 512, lanternShadows: 0, ao: false, bloom: 0.5, dof: false, smaa: false, particles: 0.4, lanternLights: 4, crystalLights: 2, transmission: false, grain: 0.03, dust: 250 },
  medium: { texScale: 0.5, caveStep: 0.72, envSize: 128, label: 'Medium', pixelRatio: 1, shadows: true, shadowSize: 1024, lanternShadows: 0, ao: false, bloom: 0.6, dof: true, smaa: false, particles: 0.7, lanternLights: 6, crystalLights: 3, transmission: false, grain: 0.04, dust: 500 },
  high: { texScale: 1, caveStep: 0.6, envSize: 256, label: 'High', pixelRatio: 1.25, shadows: true, shadowSize: 2048, lanternShadows: 1, ao: true, bloom: 0.65, dof: true, smaa: true, particles: 1, lanternLights: 8, crystalLights: 4, transmission: true, grain: 0.045, dust: 900 },
  ultra: { texScale: 1, caveStep: 0.6, envSize: 256, label: 'Ultra', pixelRatio: 2, shadows: true, shadowSize: 4096, lanternShadows: 2, ao: true, bloom: 0.7, dof: true, smaa: true, particles: 1.4, lanternLights: 10, crystalLights: 4, transmission: true, grain: 0.045, dust: 1500 },
};
export const QUALITY_ORDER = ['low', 'medium', 'high', 'ultra'];
