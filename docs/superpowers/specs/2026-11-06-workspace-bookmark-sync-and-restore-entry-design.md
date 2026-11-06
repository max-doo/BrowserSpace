# Workspace Bookmark Sync and Restore Entry Design

## Intent & Why
- When users delete a workspace, they may want to completely clean up the corresponding bookmarks and bookmark folder in Chrome as well, instead of leaving orphaned bookmark folders in the browser bookmarks bar.
- When creating a new workspace, users should have a direct shortcut/entry to create/restore a workspace directly from existing bookmark folders, without having to navigate into Settings -> Backup & Restore.

## Goals
1. Provide an optional checkbox `deleteBookmarks` in the workspace delete confirmation dialog (defaulting to unchecked to prevent accidental loss).
2. If `deleteBookmarks: true`, delete the associated bookmark folder in Chrome via `chrome.bookmarks.removeTree` and clean up `bookmarkLinks` storage.
3. If `deleteBookmarks: false` (or unchecked), preserve the browser bookmarks folder and bookmarks, but unbind/clean up the mapping in `bookmarkLinks` so the folder can be restored or reused later without being stuck as "linked".
4. Add an entry button or action in the "New Workspace" dialog (`editor.kind === "workspace"` and `!editor.id`) that switches directly to `bookmarkWorkspaceRestore` mode.
5. Provide localized strings in `zh` and `en` for new UI elements and options.

## Non-Goals & Anti-Goals
- Non-Goal: Deleting root or unmodifiable system bookmark folders (must gracefully ignore or protect).
- Anti-Goal: Making `deleteBookmarks` checked by default (could lead to irreversible bookmark deletion).
- Non-Goal: Redesigning the bookmark restoration algorithm itself (reusing existing `BookmarkWorkspaceRestore` component and `BOOKMARK_WORKSPACES_RESTORE` action).

## Constraints
- Chrome Bookmarks API permissions and types: `chrome.bookmarks.removeTree`, `chrome.bookmarks.getTree`, `chrome.bookmarks.get`.
- Backward compatibility: Existing `WORKSPACE_REMOVE` without `deleteBookmarks` must continue to behave safely (treat as `false`).
- Action validation in `packages/contracts/workspace.ts` is strict: must allow `deleteBookmarks` boolean property.

## Approaches
1. **Bookmark Cleanup Approach**:
   - Add `removeWorkspace(workspaceId: string, deleteBookmarkTree: boolean)` in `BookmarkSync`.
   - If `deleteBookmarkTree` is true, locate the folder ID from `links.folders[workspaceId]`. If it exists and is modifiable, call `api.bookmarks.removeTree(folderId)`.
   - Then delete `links.folders[workspaceId]`, `links.managedFolders?.[workspaceId]`, and any `links.bookmarks` that belonged to shortcuts in this workspace.
   - If `deleteBookmarkTree` is false, only clean up `links.folders[workspaceId]`, `links.managedFolders?.[workspaceId]`, and `links.bookmarks` for shortcuts in that workspace.
2. **New Workspace Entry Approach**:
   - In `apps/extension/src/sidepanel/App.tsx`, inside `editor.kind === "workspace" && !editor.id`, render a secondary action / button ("从书签中新建..." / "Create from bookmarks..."), which calls `setEditor({ kind: "bookmarkWorkspaceRestore" })`.
