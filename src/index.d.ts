import type { ModelFile } from "./files.js";

export { findProblem, type Problem } from "./support.js";

/** A tool that LFM3 can ask for. It never runs one itself. */
export interface Tool {
  name: string;
  description: string;
  /** What it needs, as a JSON Schema. */
  parameters: object;
}

export interface ToolCall {
  name: string;
  args: Record<string, string>;
}

/** What LFM3 wrote. Add it to the messages as it is. */
export interface Answer {
  role: "assistant";
  content: string;
  /** What it thought before, or an empty text. */
  thought?: string;
  /** The tool it wants to be used, if any. */
  call?: ToolCall;
  /**
   * The tokens of the answer. With them the next question starts sooner. They
   * may be left out, for example when a chat is saved.
   */
  tokens?: number[];
}

export type Message =
  { role: "system" | "user" | "tool"; content: string } | Answer;

export interface LoadOptions {
  /** Whether to use the drafter, for faster answers. True by default. */
  drafter?: boolean;
  /** Called while the files are downloaded, with numbers of bytes. */
  onProgress?: (progress: { loaded: number; total: number }) => void;
  /** Cancels loading between stages, including an active download. */
  signal?: AbortSignal;
  /** Gets a file in another way. Nothing is downloaded or kept then. */
  file?: (file: ModelFile) => Uint8Array | Promise<Uint8Array>;
}

export interface ChatOptions {
  /** Fixed DSpark block size. Omit for adaptive verification and pauses. */
  draftLength?: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  /** Whether to think first: better at sums and puzzles, but slower. */
  think?: boolean;
  tools?: Tool[];
  /** A non-negative integer. Includes thought tokens. */
  maxTokens?: number;
  /** Stops between GPU steps. The stream throws the signal's reason. */
  signal?: AbortSignal;
}

export declare class Lfm3 {
  private constructor();
  static load(options?: LoadOptions): Promise<Lfm3>;

  /**
   * Answers the last message. Each step gives the whole answer so far. Leave the
   * loop to stop it.
   * @throws {TooLongError} when the last question alone is too long
   */
  chat(
    messages: Message[],
    options?: ChatOptions,
  ): AsyncGenerator<Required<Omit<Answer, "call">> & Pick<Answer, "call">>;

  /** Reads the instructions of a chat to come, so that it starts sooner. */
  prepare(messages: Message[], options?: { tools?: Tool[] }): Promise<void>;

  /** Waits for active work, then frees GPU resources. Safe to repeat. */
  dispose(): Promise<void>;
}

export declare class TooLongError extends RangeError {}
