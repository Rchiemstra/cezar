import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

/**
 * Workflow switches: on/off values that a project's own workflow scripts read while a task runs,
 * so something can be turned off (or a running flow held) without editing the workflow.
 *
 * `.ai/cezar/switches.json` is a flat map of booleans and belongs to the project's scripts; cezar
 * only shows it and flips keys that are already there. `.ai/cezar/switch-labels.json` is optional
 * and gives the keys a name, an explanation, a group and an order. Without `switches.json` there
 * are no switches and the cockpit shows nothing.
 */
export interface WorkflowSwitch {
  key: string;
  on: boolean;
  label: string;
  help?: string;
  group?: string;
  /** Worth noticing while it is on (a pause, a hold): the cockpit's button then shows the label. */
  alert?: boolean;
}
export interface WorkflowSwitches {
  switches: WorkflowSwitch[];
  /** Set when `switches.json` exists but cannot be used. */
  problem?: string;
}

const valuesSchema = z.record(z.string(), z.boolean());
const labelsSchema = z.array(
  z.object({
    key: z.string(),
    label: z.string(),
    help: z.string().optional(),
    group: z.string().optional(),
    alert: z.boolean().optional(),
  }),
);

const switchesPath = (dataDir: string) => join(dataDir, 'switches.json');

/** The parsed file, or `undefined` when it does not exist. Throws when it is not usable JSON. */
function readJson(path: string): unknown {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
  return JSON.parse(text);
}

function readValues(dataDir: string): Map<string, boolean> | undefined {
  const raw = readJson(switchesPath(dataDir));
  if (raw === undefined) return undefined;
  return new Map(Object.entries(valuesSchema.parse(raw)));
}

export function readWorkflowSwitches(dataDir: string): WorkflowSwitches {
  let values: Map<string, boolean> | undefined;
  try {
    values = readValues(dataDir);
  } catch {
    return { switches: [], problem: 'switches.json is not a JSON object with only true and false values' };
  }
  if (!values) return { switches: [] };
  let labels: z.infer<typeof labelsSchema> = [];
  try {
    labels = labelsSchema.parse(readJson(join(dataDir, 'switch-labels.json')) ?? []);
  } catch {
    // Names are decoration: the switches still work under their keys.
  }
  const switches: WorkflowSwitch[] = [];
  for (const label of labels) {
    const on = values.get(label.key);
    if (on === undefined) continue;
    values.delete(label.key);
    switches.push({ ...label, on });
  }
  for (const [key, on] of values) switches.push({ key, on, label: key });
  return { switches };
}

/**
 * Flip one switch; `undefined` when the file has no such key. Synchronous from read to rename, so
 * two requests cannot lose each other's change and a script never reads half a file.
 */
export function setWorkflowSwitch(dataDir: string, key: string, on: boolean): WorkflowSwitches | undefined {
  const values = readValues(dataDir);
  if (!values?.has(key)) return undefined;
  values.set(key, on);
  const path = switchesPath(dataDir);
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(Object.fromEntries(values), null, 2)}\n`, 'utf8');
    renameSync(tmp, path);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
  return readWorkflowSwitches(dataDir);
}
