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
  /** Stops the download. The next one goes on from there. */
  signal?: AbortSignal;
  /** Gets a file in another way. Nothing is downloaded or kept then. */
  file?: (file: ModelFile) => Uint8Array | Promise<Uint8Array>;
}

export interface ChatOptions {
  /** Whether to think first: better at sums and puzzles, but slower. */
  think?: boolean;
  tools?: Tool[];
  /** The most tokens to write, thoughts included. */
  maxTokens?: number;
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

  /** Frees the memory of the graphics chip. */
  dispose(): Promise<void>;
}

export declare class TooLongError extends RangeError {}
