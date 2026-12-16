import { revealOutlineTarget } from "./navigation.js";

const sdk = window.typora.view;
const status = document.querySelector("#status");
const preview = document.querySelector("#preview");
const select = document.querySelector("#select");
const modes = document.querySelector("#modes");
const branchMode = document.querySelector("#branch-mode");
const depthMode = document.querySelector("#depth-mode");
const markdown = document.querySelector("#markdown");
const targets = document.querySelector("#targets");
const navigationStatus = document.querySelector("#navigation-status");
let blocksById = new Map();
let mode;
let active;
let snapshot;
let toolbar;

function update(value) {
  const canSwitch = Boolean(value?.alternate);
  const latest = canSwitch && mode !== value.mode ? value.alternate : value?.markdown;
  modes.hidden = !canSwitch;
  branchMode.setAttribute("aria-pressed", String(mode === "branch"));
  depthMode.setAttribute("aria-pressed", String(mode === "depth"));
  if (canSwitch) depthMode.textContent = `前 ${value.levels} 层`;
  status.hidden = Boolean(latest);
  markdown.hidden = !latest;
  if (preview.value !== (latest ?? "")) preview.value = latest ?? "";
  if (toolbar) toolbar.update({ hidden: !latest });
  const entries = latest && typeof sdk.reveal === "function" ? value.targets?.[mode] : undefined;
  targets.hidden = !entries?.length;
  if (!latest || targets.hidden) markdown.open = Boolean(latest);
  navigationStatus.hidden = true;
  targets.replaceChildren();
  const fragment = document.createDocumentFragment();
  for (const target of entries ?? []) {
    const row = document.createElement("li");
    row.style.paddingInlineStart = Math.min(6, target.depth) * 10 + "px";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = target.text;
    button.addEventListener("click", async () => {
      const reached = await revealOutlineTarget(target, blocksById, (range) => sdk.reveal(range)).catch(() => false);
      if (!button.isConnected) return;
      navigationStatus.textContent = reached ? "" : "列表已变化，请重新查看。";
      navigationStatus.hidden = reached;
    });
    row.append(button);
    fragment.append(row);
  }
  targets.append(fragment);
}

async function refresh() {
  const key = active;
  if (!key) return;
  const next = (await sdk.storage.get("outline-preview"))?.[key];
  if (active !== key || next?.stamp === snapshot?.stamp) return;
  snapshot = next;
  mode = next?.mode;
  update(next);
}

branchMode.addEventListener("click", () => { mode = "branch"; update(snapshot); });
depthMode.addEventListener("click", () => { mode = "depth"; update(snapshot); });
select.addEventListener("click", () => { preview.focus(); preview.select(); });
sdk.onDocument(({ blocks }) => {
  blocksById = new Map(blocks.map((block) => [block.id, block]));
  if (sdk.capabilities?.toolbar && !toolbar) {
    toolbar = sdk.Toolbar({
      hidden: true,
      buttons: [sdk.Button({
        id: "copy-branch",
        label: "复制列表",
        role: "copy",
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 8V4H4v12h4"/></svg>',
        onClick: ({ clipboard }) => clipboard.writeText(preview.value),
      })],
    });
  }
  if (blocks[0]?.id === active) return;
  active = blocks[0]?.id;
  snapshot = undefined;
  update();
  void refresh().catch(() => {});
});
setInterval(() => { void refresh().catch(() => {}); }, 450);
