/**
 * @medicine-wheel/graph-viz/wheel
 *
 * The whole wheel as one interactive canvas, and the pure modules under it.
 * No runtime dependency beyond React: nothing here pulls React Flow.
 */
export { WheelCanvas, beingShape } from './WheelCanvas.js';
export type { WheelCanvasProps, WheelCanvasHandle } from './WheelCanvas.js';
export { WHEEL_CANVAS_CSS } from './styles.js';
export * from './viewport.js';
export * from './routes.js';
export * from './labels.js';
export * from './scene.js';
export * from './stage.js';
