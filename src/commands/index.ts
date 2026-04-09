import type { CommandDefinition } from "../contracts/types.ts";
import { approveCommand } from "./approve.ts";
import { buildCommand } from "./build.ts";
import { decideCommand } from "./decide.ts";
import { initCommand } from "./init.ts";
import { scanCommand } from "./scan.ts";

export const commands: readonly CommandDefinition[] = [
  initCommand,
  scanCommand,
  decideCommand,
  approveCommand,
  buildCommand
];

export function getCommand(name: string): CommandDefinition | undefined {
  return commands.find((command) => command.name === name);
}

