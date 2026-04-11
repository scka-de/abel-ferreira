import type { CommandDefinition } from "../contracts/types.ts";
import { approveCommand } from "./approve.ts";
import { buildCommand } from "./build.ts";
import { decideCommand } from "./decide.ts";
import { initCommand } from "./init.ts";
import { publishCommand } from "./publish.ts";
import { saveCommand } from "./save.ts";
import { scanCommand } from "./scan.ts";
import { statusCommand } from "./status.ts";
import { taskCommand } from "./task.ts";

export const commands: readonly CommandDefinition[] = [
  initCommand,
  scanCommand,
  decideCommand,
  taskCommand,
  statusCommand,
  saveCommand,
  publishCommand,
  // Aliases — kept for backwards compatibility
  approveCommand,
  buildCommand
];

export function getCommand(name: string): CommandDefinition | undefined {
  return commands.find((command) => command.name === name);
}
