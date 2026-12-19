import { ALARM_AUTO_SYNC } from "./lib/constants.js";
import { getApiToken, syncAllTasks } from "./lib/store.js";

async function scheduleAutoSync() {
  const minutes = Number(typora.settings.get("autoSyncMinutes") ?? 15);
  await typora.alarms.clear(ALARM_AUTO_SYNC);
  if (Number.isFinite(minutes) && minutes >= 1) {
    await typora.alarms.create(ALARM_AUTO_SYNC, {
      delayInMinutes: minutes,
      periodInMinutes: minutes,
    });
  }
}

async function runSilentSync() {
  try {
    const token = await getApiToken(typora);
    if (!token) return null;
    return await syncAllTasks(typora);
  } catch (err) {
    console.warn("[Dida background] sync failed:", err?.message || err);
    return null;
  }
}

export async function activate(ctx) {
  await scheduleAutoSync();

  ctx.subscriptions.push(
    typora.settings.onDidChange(() => {
      void scheduleAutoSync();
    }),
    typora.alarms.onAlarm((name) => {
      if (name === ALARM_AUTO_SYNC) {
        void runSilentSync();
      }
    }),
    typora.runtime.onConnect((port) => {
      port.onMessage(async (msg) => {
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "sync") {
          try {
            const cache = await syncAllTasks(typora);
            await port.postMessage({ id: msg.id, ok: true, data: cache });
          } catch (err) {
            await port.postMessage({ id: msg.id, ok: false, error: err?.message || String(err) });
          }
        } else if (msg.type === "reschedule") {
          await scheduleAutoSync();
          await port.postMessage({ id: msg.id, ok: true });
        }
      });
    })
  );
}

export function deactivate() {}
