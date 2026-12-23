## Find the notes behind an idea

Open **Workspace** beside a saved note to see which files link to it, which notes it mentions, and which references need attention.

The preview shows **Workspace** on the right, with three linked notes and a backlink from **Research workflow**. The sample note on the left includes a screenshot of Google running in [Chrome View for Windows](https://github.com/0Murat0654/typora-extensions-and-themes#chrome-view-for-typora), a separate install for Typora 1.14.18. The store package provides the note tools only.

## Try it with two notes

1. Open a folder in Typora with two saved files, `Experiment.md` and `Decision.md`.
2. In `Experiment.md`, run **Link a note** from the inline command palette and select `Decision.md`. The extension inserts `[[Decision]]` at the cursor.
3. Save the experiment. Run **Refresh index** to include the new link immediately, or wait for the next automatic refresh.
4. Open `Decision.md` and select **Workspace** in the detail area. Clear any search or type filter. Under **Backlinks**, you should see the experiment.

The link lives in your Markdown. The extension calculates the backlink without editing `Decision.md`.

## Find and review your notes

- **Workspace** searches titles, relative paths, types, IDs and tags. Try `#research` and select **Experiment** to narrow the results. The type filter uses the `type` field in Markdown front matter.
- **Link a note** shows file paths alongside titles. When two notes share a name, choose the one in the right folder. The command inserts a relative wiki link.
- **Linked notes** lists incoming links, outgoing links and references that could not be resolved. The index recognizes wiki links and local Markdown links.
- **Workspace commands** lets you search commands by name or description.

Selecting a search result opens the file on Typora builds that support opening files from detail views. On older builds the list is read-only.

## Start a structured note

Choose a template through **Workspace commands** in a blank document. Each command inserts front matter and headings at the cursor. The templates are also available as template files.

| Template | When to use it |
| --- | --- |
| Foundation | Explain a concept in your own words and test it with a counterexample. |
| Investigation | Compare competing explanations and assess the evidence for each. |
| Implementation | Plan a build, check the result and document how to roll it back. |
| Workflow | Record a repeatable procedure, its inputs and its quality checks. |
| Experiment | Make a prediction, record observations and decide what to test next. |

## Permissions and privacy

**Workspace read** lets the extension scan saved Markdown files in the first open folder at startup, once a minute and on demand. Large folders can take longer to scan. The view reports skipped files and flags when the file list reaches 5,000 entries.

**Document write** lets the commands you select insert a link or template at the cursor. The extension reads the current document path to calculate relative links. It does not rewrite other notes.

The extension stores its index locally, including paths, titles, tags, types, identifiers and references. It requests no network access and runs no external programs.

## Looking for Chrome inside Typora?

[Chrome View for Windows](https://github.com/0Murat0654/typora-extensions-and-themes#chrome-view-for-typora) is a separate project for Typora 1.14.18. Its screenshots show Google, ChatGPT and Twitch inside notes. Installing Typora Workspace here adds the note tools described above. It does not install a browser helper.

Created by [0Murat0654](https://github.com/0Murat0654) for Typora 2.0.
