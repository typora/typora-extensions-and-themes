import { indexWarning } from "./index/index-warning.js";
import { createIndex } from "./core/controller.js";
import { registerDetailSnapshots } from "./core/details.js";
import { relativePath } from "./core/scan.js";
import { registerIndexFence } from "./index/fences.js";
import { parseQuery, runQuery } from "./index/query.js";
import { createRelations, noteRelations } from "./index/relations.js";
import { createReview } from "./index/review-controller.js";
import { registerSearch } from "./index/search-controller.js";
import { parseTaskQuery, runTasks, weekTasks } from "./index/tasks.js";
import { parseTrack, runTrack } from "./index/track.js";

export function activate(ctx) {
  const index = createIndex(typora);

  registerIndexFence(typora, index, ctx.subscriptions, "query", parseQuery, runQuery, "views/query.html");
  registerIndexFence(typora, index, ctx.subscriptions, "tasks", parseTaskQuery, runTasks, "views/tasks.html");
  registerIndexFence(typora, index, ctx.subscriptions, "track", parseTrack, runTrack, "views/track.html");

  registerSearch(typora, index, ctx.subscriptions);
  const review = createReview(typora, index, ctx.subscriptions);

  let graph;
  let graphRevision;
  let disposed = false;
  let activeDemands = { relations: false, week: false, review: false };

  registerDetailSnapshots(
    typora,
    index,
    ctx.subscriptions,
    async (records, documentPath, state) => {
      if (disposed) return {};
      const detail = { indexWarning: indexWarning(state) };
      if (activeDemands.relations) {
        if (!graph || state.revision !== graphRevision) {
          graph = createRelations(records);
          graphRevision = state.revision;
        }
        const path = relativePath(state.root, documentPath);
        detail.relations = path ? (noteRelations(graph, path) ?? null) : null;
      }
      if (activeDemands.week) {
        detail.week = weekTasks(records);
      }
      if (activeDemands.review) {
        detail.review = await review.model(state);
      }
      return detail;
    },
    async (context) => {
      if (disposed) return false;
      const now = Date.now();
      const [rel, week, rev] = await Promise.all([
        typora.storage.get("relations-demand"),
        typora.storage.get("week-demand"),
        typora.storage.get("review-demand"),
      ]);
      if (disposed) return false;
      activeDemands = {
        relations: (rel?.[context] ?? 0) > now,
        week: (week?.[context] ?? 0) > now,
        review: (rev?.[context] ?? 0) > now,
      };
      return activeDemands.relations || activeDemands.week || activeDemands.review;
    },
  );

  const report = (error) => typora.ui.toast(`工作区索引更新失败：${error.message}`);
  const rebuildIndex = async () => {
    try {
      await index.rebuild({ announce: true });
    } catch (error) {
      await report(error);
    }
  };

  let pendingUpdate;
  ctx.subscriptions.push(
    typora.commands.register("rebuild-workspace", rebuildIndex),
    typora.commands.register("rebuild-flashcards", rebuildIndex),
    typora.commands.register("export-flashcards", () => review.exportCommand()),
    typora.commands.register("import-flashcards", () => review.importCommand()),
    typora.document.onDidChange(() => {
      if (disposed) return;
      clearTimeout(pendingUpdate);
      pendingUpdate = setTimeout(() => {
        if (!disposed) void index.updateCurrent().catch(report);
      }, 300);
    }),
    {
      dispose() {
        disposed = true;
        clearTimeout(pendingUpdate);
      },
    },
  );
}
