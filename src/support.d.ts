/**
 * - insecure: the address of the page must start with https://
 * - no-webgpu: this browser has no WebGPU
 * - no-graphics: it has, but found no graphics chip that it can use
 * - no-16-bit: the graphics chip lacks 16-bit numbers (shader-f16)
 * - too-small: it can't hold a model of this size
 */
export type Problem =
  "insecure" | "no-webgpu" | "no-graphics" | "no-16-bit" | "too-small";

/** Looks for what keeps LFM3 from running here. Nothing means it can run. */
export declare function findProblem(): Promise<Problem | undefined>;
