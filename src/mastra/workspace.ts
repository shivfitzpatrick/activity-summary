import fs from 'node:fs';
import { LocalFilesystem, Workspace, WORKSPACE_TOOLS } from '@mastra/core/workspace';
import { config } from './lib/config.ts';

fs.mkdirSync(config.orgDir, { recursive: true });

const FS = WORKSPACE_TOOLS.FILESYSTEM;

/**
 * The agent's only file access. Every path is confined to config.orgDir
 * (contained: true rejects absolute paths, `..`, and symlink escapes with PermissionError).
 * Tools are deny-by-default; only what's needed for filing org notes is enabled.
 * This is an application-level guard; the systemd unit (deploy/install-systemd.sh)
 * enforces the same boundary at the OS level.
 */
export const orgWorkspace = new Workspace({
  id: 'org-workspace',
  filesystem: new LocalFilesystem({
    id: 'org-agent-dir',
    basePath: config.orgDir,
    contained: true,
  }),
  tools: {
    enabled: false,
    [FS.READ_FILE]: { enabled: true },
    [FS.LIST_FILES]: { enabled: true },
    [FS.FILE_STAT]: { enabled: true },
    [FS.MKDIR]: { enabled: true },
    [FS.WRITE_FILE]: { enabled: true },
    // Edits to existing files (e.g. the index) must be based on what's actually there.
    [FS.EDIT_FILE]: { enabled: true, requireReadBeforeWrite: true },
  },
});
