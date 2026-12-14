# Typora Workspace

An independent Markdown workspace extension by 0Murat0654 for Typora 2.0.

## Connect two notes

1. Open a folder with two saved Markdown notes. In the first note, run **Link a note** from the inline command palette and select the second.
2. Save the first note. Run **Refresh index** to include the new reference immediately.
3. Open the second note and select **Workspace** in the detail area. Look for the first note under **Backlinks**. Selecting a result opens it on builds that support opening files from detail views. Older builds display the list in read-only mode.

Search the Workspace list by title, relative path or #tag. Filter by the type field in front matter. **Linked notes** lists incoming, outgoing and unresolved references. For duplicate names, use the picker to insert a relative path.

## Start a structured note

Run **Workspace commands** and search for Foundation, Investigation, Implementation, Workflow or Experiment. Use these commands in a blank document because they insert front matter and headings at the cursor. The five templates are also available as template files.

## Permissions and limits

- Workspace read lets the extension index saved Markdown files in the first open folder. The index refreshes once per minute and on demand. Large folders may take time. Unreadable files are skipped.
- Document write lets the selected command insert a reference or template. The extension does not edit other files.
- The extension keeps a local index of paths, titles, tags, types, identifiers and references in extension storage. It requests no network access.

This store edition does not include native browser windows or modifications to the editor installation.

