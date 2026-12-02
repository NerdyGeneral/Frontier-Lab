import type { ModelVersion } from '../contracts/types';
import type { RoutingMeasurements } from '../contracts/calibrated-routing';

// Only transient synthetic service objects receive this measurement. Raw or
// saved ModelVersion fields can never forge it, and nothing survives cloning.
const measurements = new WeakMap<ModelVersion, { selected: RoutingMeasurements; primary: RoutingMeasurements }>();
export function bindCalibratedService(model: ModelVersion, selected: RoutingMeasurements, primary: RoutingMeasurements): ModelVersion {
  measurements.set(model, { selected, primary });
  return model;
}
export function calibratedServiceMeasurement(model: ModelVersion): { selected: RoutingMeasurements; primary: RoutingMeasurements } | undefined {
  return measurements.get(model);
}
