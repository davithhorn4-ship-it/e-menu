import { Global, Injectable, type MessageEvent, Module } from '@nestjs/common';
import {
  filter,
  interval,
  map,
  merge,
  type Observable,
  of,
  Subject,
} from 'rxjs';

/**
 * What changed: the topic (which list) and the branch. Dashboards listen on
 * a Server-Sent Events stream and reload that list only when it changed,
 * instead of polling.
 */
export type LiveTopic = 'orders' | 'service-calls';
export type LiveChange = { topic: LiveTopic; branchId: string };

/** A comment line now and then keeps proxies from closing an idle stream. */
const KEEP_ALIVE_MS = 25_000;

/**
 * In-process change signals. Services call emit() after a write succeeded.
 *
 * It lives in this API process only. With more than one API instance behind
 * a load balancer, replace the Subject with a shared channel (for example
 * Postgres LISTEN/NOTIFY or Redis pub/sub); nothing else has to change.
 */
@Injectable()
export class LiveEvents {
  private readonly changes = new Subject<LiveChange>();

  emit(topic: LiveTopic, branchId: string): void {
    this.changes.next({ topic, branchId });
  }

  /** Changes of one topic in the given branches. */
  watch(topic: LiveTopic, branchIds: string[]): Observable<LiveChange> {
    const allowed = new Set(branchIds);
    return this.changes
      .asObservable()
      .pipe(filter((c) => c.topic === topic && allowed.has(c.branchId)));
  }
}

/**
 * The event stream sent to the browser: "ready" when it opens, "change" with
 * { branchId } for each change, and "ping" every 25 s.
 */
export function toEventStream(
  changes: Observable<LiveChange>,
): Observable<MessageEvent> {
  return merge(
    of({ type: 'ready', data: {} }),
    changes.pipe(
      map((change) => ({
        type: 'change',
        data: { branchId: change.branchId },
      })),
    ),
    interval(KEEP_ALIVE_MS).pipe(map(() => ({ type: 'ping', data: {} }))),
  );
}

/** Global: any module's service can inject LiveEvents. */
@Global()
@Module({ providers: [LiveEvents], exports: [LiveEvents] })
export class LiveModule {}
