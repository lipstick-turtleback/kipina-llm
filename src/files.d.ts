export interface ModelFile {
  name: string;
  url: string;
  /** In bytes. */
  size: number;
  /** The SHA-256 of each piece of 8 MB. */
  pieces: string[];
}

/** What LFM3 needs, and what the drafter needs besides. */
export declare const files: { model: ModelFile[]; drafter: ModelFile[] };

/** The bytes in each piece of a file. */
export declare const pieceSize: number;

/** Opens a place in the browser's Cache Storage, "kipina-llm" by default. */
export declare function openStore(name?: string): Promise<Cache>;

/** The names of all pieces that are here, for `kept`. */
export declare function namesIn(store: Cache): Promise<Set<string>>;

/** How many bytes of a file are here. */
export declare function kept(names: Set<string>, file: ModelFile): number;

/**
 * Downloads what is missing of a file, and checks it. Fails with an error named
 * ServerError, DamagedError or NetworkError, or as `fetch` does.
 */
export declare function download(
  store: Cache,
  file: ModelFile,
  options?: {
    /** Another address to get it from. */
    url?: string | URL;
    signal?: AbortSignal;
    /** Gets the bytes that arrived; less than 0 for a damaged piece. */
    onBytes?: (bytes: number) => void;
  },
): Promise<void>;

export declare function read(
  store: Cache,
  file: ModelFile,
): Promise<Uint8Array>;

/** Deletes everything that doesn't belong to `files`. */
export declare function tidy(store: Cache, files: ModelFile[]): Promise<void>;

/** The exact set of files Lfm3.load needs for the chosen mode. */
export declare function filesFor(options?: { drafter?: boolean }): ModelFile[];
