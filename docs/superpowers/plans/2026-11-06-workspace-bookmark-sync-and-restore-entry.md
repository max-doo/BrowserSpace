# Workspace Bookmark Sync and Restore Entry Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow users to delete corresponding bookmark folders when removing a workspace, and provide a direct entry in the "New Workspace" dialog to create workspaces from existing bookmarks.

**Architecture:** Extend the `WORKSPACE_REMOVE` contract with an optional `deleteBookmarks` boolean flag; enhance `BookmarkSync` to handle removing the Chrome bookmark tree and cleaning up bookmark link records; update the delete confirmation modal with a checkbox and the new workspace modal with a button to switch to the bookmark workspace restore flow.

**Tech Stack:** TypeScript, React, Chrome Extension API (Bookmarks & Storage), Vitest.

**Spec:** `docs/superpowers/specs/2026-11-06-workspace-bookmark-sync-and-restore-entry-design.md`

## Global Constraints

- Action validation in `packages/contracts/workspace.ts` strictly validates keys and types via `validateAction`.
- The `deleteBookmarks` checkbox in the delete modal must be unchecked by default to prevent accidental bookmark deletion.
- Bookmark deletion in Chrome must be safe: do not throw or crash if the bookmark folder was already deleted by the user or is unmodifiable.
- When `deleteBookmarks` is false, `bookmarkLinks` mappings for that workspace must still be cleaned up so the folder can be reused/restored in the future.
- Support both Chinese (`zh`) and English (`en`) localization.

## Review Focus

1. Deleting workspace when `deleteBookmarks: false` preserves Chrome bookmarks while cleaning up `bookmarkLinks.folders` and `bookmarkLinks.bookmarks`.
2. Deleting workspace when `deleteBookmarks: true` invokes `chrome.bookmarks.removeTree` on the folder, removing both bookmarks and folder, and cleans up `bookmarkLinks`.
3. Calling `WORKSPACE_REMOVE` when bookmark folder is missing or `api.bookmarks` is undefined does not crash the service.
4. "New Workspace" modal displays "Create from bookmarks..." button which switches `editor` to `{ kind: "bookmarkWorkspaceRestore" }`.
5. "Edit Workspace" modal (`editor.id` exists) does not display the "Create from bookmarks..." button.

---

### Task 1: Action Contract and Validation for `deleteBookmarks`

**Files:**
- Modify: `packages/contracts/workspace.ts:114-115,299-300,343-345`
- Test: `tests/workspace.test.ts`

**Interfaces:**
- Consumes: Existing `Action` type and `validateAction` in `packages/contracts/workspace.ts`.
- Produces: Updated `WORKSPACE_REMOVE` action supporting optional `deleteBookmarks?: boolean`.

- [ ] **Step 1: Write failing validation test for `deleteBookmarks` in `WORKSPACE_REMOVE`**

In `tests/workspace.test.ts`, add test verifying `validateAction` accepts `{ type: "WORKSPACE_REMOVE", id: "w1", closeTabs: false, deleteBookmarks: true }` and rejects non-boolean `deleteBookmarks`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/workspace.test.ts -t "validates WORKSPACE_REMOVE deleteBookmarks"`
Expected: FAIL due to schema rejection of `deleteBookmarks`.

- [ ] **Step 3: Update `packages/contracts/workspace.ts`**

Update `Action` union:
```typescript
| { type: "WORKSPACE_REMOVE"; id: string; closeTabs: boolean; deleteBookmarks?: boolean }
```
Add `"deleteBookmarks"` to `keys.WORKSPACE_REMOVE`.
Update `validateAction` case:
```typescript
case "WORKSPACE_REMOVE":
  return (
    str("id") &&
    typeof a.closeTabs === "boolean" &&
    (a.deleteBookmarks === undefined || typeof a.deleteBookmarks === "boolean")
  );
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run tests/workspace.test.ts -t "validates WORKSPACE_REMOVE deleteBookmarks"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/contracts/workspace.ts tests/workspace.test.ts
git commit -m "feat(contracts): support deleteBookmarks in WORKSPACE_REMOVE action"
```

---

### Task 2: Background Bookmark Cleanup in `BookmarkSync` and `WorkspaceService`

**Files:**
- Modify: `apps/extension/src/background/bookmark-sync.ts`
- Modify: `apps/extension/src/background/workspace-service.ts:902-938`
- Test: `tests/bookmark-sync.test.ts`
- Test: `tests/workspace.test.ts`

**Interfaces:**
- Consumes: `links()` and `save(links)` in `BookmarkSync`.
- Produces: `BookmarkSync.removeWorkspace(workspaceId: string, deleteBookmarkTree: boolean, shortcutIds: string[]): Promise<void>`.

- [ ] **Step 1: Write failing tests in `tests/bookmark-sync.test.ts`**

Add tests for:
1. `removeWorkspace(workspaceId, true, shortcutIds)` deletes folder via `removeTree`/`remove` and deletes link entries.
2. `removeWorkspace(workspaceId, false, shortcutIds)` leaves bookmarks in tree but cleans up link entries.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm vitest run tests/bookmark-sync.test.ts -t "removeWorkspace"`
Expected: FAIL because `removeWorkspace` is not defined on `BookmarkSync`.

- [ ] **Step 3: Implement `removeWorkspace` in `apps/extension/src/background/bookmark-sync.ts` and call it in `workspace-service.ts`**

In `BookmarkSync`:
```typescript
async removeWorkspace(workspaceId: string, deleteBookmarkTree: boolean, shortcutIds: string[] = []) {
  const links = await this.links();
  const folderId = links.folders[workspaceId];
  if (deleteBookmarkTree && folderId) {
    const folder = await this.node(folderId);
    if (folder && !folder.url && !folder.unmodifiable) {
      if ("removeTree" in this.api.bookmarks && typeof this.api.bookmarks.removeTree === "function") {
        await this.api.bookmarks.removeTree(folderId);
      } else {
        await this.api.bookmarks.remove(folderId);
      }
    }
  }
  delete links.folders[workspaceId];
  if (links.managedFolders) delete links.managedFolders[workspaceId];
  for (const sid of shortcutIds) {
    delete links.bookmarks[sid];
  }
  await this.save(links);
}
```

In `apps/extension/src/background/workspace-service.ts` inside `case "WORKSPACE_REMOVE"`:
```typescript
const removedShortcuts = config.shortcuts
  .filter((s) => s.workspaceId === action.id)
  .map((s) => s.id);
if (this.api.bookmarks) {
  await new BookmarkSync(this.api).removeWorkspace(
    action.id,
    Boolean(action.deleteBookmarks),
    removedShortcuts,
  );
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm vitest run tests/bookmark-sync.test.ts` and `pnpm vitest run tests/workspace.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/extension/src/background/bookmark-sync.ts apps/extension/src/background/workspace-service.ts tests/bookmark-sync.test.ts tests/workspace.test.ts
git commit -m "feat(background): support deleting bookmark folder when removing workspace"
```

---

### Task 3: UI Updates (Delete Checkbox & New Workspace Entry) and i18n

**Files:**
- Modify: `apps/extension/src/i18n/en.ts`
- Modify: `apps/extension/src/i18n/zh.ts`
- Modify: `apps/extension/src/sidepanel/App.tsx:1497-1523,1559-1579`
- Modify: `apps/extension/src/sidepanel/style.css` (if needed for button spacing)
- Test: `tests/locales.test.ts`

**Interfaces:**
- Consumes: `t("deleteWorkspaceBookmarks")`, `t("createFromBookmarks")`, `setEditor`.
- Produces: UI elements in App.tsx delete form and workspace form.

- [ ] **Step 1: Write failing test in `tests/locales.test.ts` checking new translation keys**

Ensure keys `deleteWorkspaceBookmarks` and `createFromBookmarks` exist in both `zh` and `en`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/locales.test.ts`
Expected: FAIL if keys are asserted.

- [ ] **Step 3: Update i18n files and `App.tsx`**

1. In `apps/extension/src/i18n/zh.ts`:
   - `deleteWorkspaceBookmarks: "同时删除关联的书签及文件夹",`
   - `createFromBookmarks: "从书签中新建...",`
2. In `apps/extension/src/i18n/en.ts`:
   - `deleteWorkspaceBookmarks: "Also delete linked bookmarks and folder",`
   - `createFromBookmarks: "Create from bookmarks...",`
3. In `apps/extension/src/sidepanel/App.tsx`:
   - In `editor.kind === "workspace"`:
     Wrap buttons in `<div className="form-actions">`:
     ```tsx
     <div className="form-actions">
       {!editor.id && (
         <button
           type="button"
           className="secondary-button"
           onClick={() => setEditor({ kind: "bookmarkWorkspaceRestore" })}
         >
           {t("createFromBookmarks")}
         </button>
       )}
       <button className="primary" disabled={busy}>
         {t("save")}
       </button>
     </div>
     ```
   - In `editor.kind === "delete"`:
     Add checkbox and pass `deleteBookmarks`:
     ```tsx
     <label className="check">
       <input type="checkbox" name="deleteBookmarks" />
       {t("deleteWorkspaceBookmarks")}
     </label>
     ```
     In `onSubmit`:
     ```tsx
     submit(e, (data) => ({
       type: "WORKSPACE_REMOVE",
       id: editor.id,
       closeTabs: data.get("closeTabs") === "on",
       deleteBookmarks: data.get("deleteBookmarks") === "on",
     }))
     ```

- [ ] **Step 4: Run all tests to verify they pass**

Run: `pnpm test`
Expected: All tests PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/extension/src/i18n/ apps/extension/src/sidepanel/ tests/locales.test.ts
git commit -m "feat(ui): add delete bookmarks option and create-from-bookmarks entry in sidepanel"
```

---

### Task 4: Full Verification and Build Check

**Files:**
- All modified files

- [ ] **Step 1: Run full test suite**

Run: `pnpm test`
Expected: 100% PASS with 0 failures.

- [ ] **Step 2: Run extension build**

Run: `pnpm build` or build command in package.json
Expected: Build succeeds without type or bundle errors.
