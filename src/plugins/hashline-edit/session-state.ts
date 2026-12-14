export interface SessionModelInfo {
  providerID: string;
  modelID: string;
}

export class SessionModelCache {
  readonly #models = new Map<string, SessionModelInfo>();

  set(sessionID: string, model: SessionModelInfo): void {
    this.#models.set(sessionID, { providerID: model.providerID, modelID: model.modelID });
  }

  get(sessionID: string): SessionModelInfo | undefined {
    return this.#models.get(sessionID);
  }

  delete(sessionID: string): void {
    this.#models.delete(sessionID);
  }

  clear(): void {
    this.#models.clear();
  }
}

export interface FileSnapshot {
  mtimeMs: number;
  size: number;
}

export type FileCacheVerdict = "unread" | "fresh" | "drifted";

export class SessionFileCache {
  readonly #files = new Map<string, Map<string, FileSnapshot>>();

  record(sessionID: string, filePath: string, snapshot: FileSnapshot): void {
    let session = this.#files.get(sessionID);
    if (!session) this.#files.set(sessionID, (session = new Map()));
    session.set(filePath, {
      mtimeMs: snapshot.mtimeMs,
      size: snapshot.size,
    });
  }

  check(sessionID: string, filePath: string, current: FileSnapshot | undefined): FileCacheVerdict {
    const recorded = this.#files.get(sessionID)?.get(filePath);
    if (recorded === undefined) {
      return "unread";
    }
    if (current === undefined) {
      return "drifted";
    }
    if (current.mtimeMs !== recorded.mtimeMs || current.size !== recorded.size) {
      return "drifted";
    }
    return "fresh";
  }

  forget(sessionID: string, filePath: string): void {
    this.#files.get(sessionID)?.delete(filePath);
  }
  delete(sessionID: string) {
    this.#files.delete(sessionID);
  }

  clear(): void {
    this.#files.clear();
  }
}
