// The AVM1 action queue. Frame scripts, clip events and handler methods that a frame step, a goto or a placement
// starts are queued and run after the code that started them, in three priorities.
//
// Evidence (Ruffle AVM1 tests at commit 6cc7a26a, expected output):
// - clip_events: on(initialize) of every new clip runs before any on(construct), and both before the frame script of the
//   parent that placed the clips ("clip initialize1, clip initialize2, child initialize, clip construct, child
//   construct, frame 2"): initialize is priority 2, construct priority 1, everything else 0.
// - clip_events, tick 4: the enterFrame events queued for a clip that the same step removes do not run, while its
//   unload events do ("frame 3, child unload, clip unload, clip onUnload, frame 4"; no second "child enterframe").
//   attach_movie and duplicate_movie_clip show the same for frame scripts: a clip replaced at its depth before the queue
//   runs never prints its frame 1 line.
// - goto_frame: an action queued during a script runs after that script ("2" is traced before "// frame 2").

export type ActionPriority = 0 | 1 | 2;

export interface QueuedAction {
  /** The clip the action belongs to: when it is removed before the action runs, the action is dropped. */
  readonly owner: { readonly removed: boolean } | null;
  /** Unload actions run on a removed clip. */
  readonly runWhenRemoved: boolean;
  readonly run: () => void;
}

export class ActionQueue {
  private readonly lists: [QueuedAction[], QueuedAction[], QueuedAction[]] = [[], [], []];
  private running = false;

  push(priority: ActionPriority, action: QueuedAction): void {
    this.lists[priority].push(action);
  }

  get size(): number {
    return this.lists[0].length + this.lists[1].length + this.lists[2].length;
  }

  /**
   * Runs queued actions, highest priority first, until the queue is empty. A call made while the queue runs returns
   * at once: the running loop picks up what was queued meanwhile.
   */
  drain(): void {
    if (this.running) return;
    this.running = true;
    try {
      for (;;) {
        const list = this.lists[2].length > 0 ? this.lists[2] : this.lists[1].length > 0 ? this.lists[1] : this.lists[0];
        const next = list.shift();
        if (next === undefined) break;
        if (next.owner !== null && next.owner.removed && !next.runWhenRemoved) continue;
        next.run();
      }
    } finally {
      this.running = false;
    }
  }

  clear(): void {
    for (const l of this.lists) l.length = 0;
  }
}
