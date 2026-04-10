#!/usr/bin/env bun
import { commands, getCommand } from "./commands/index.ts";
import { formatHelp, formatResult } from "./lib/output.ts";

async function main(argv: string[]): Promise<number> {
  const [commandName, ...args] = argv;

  if (!commandName || commandName === "--help" || commandName === "-h") {
    console.log(formatHelp(commands));
    return 0;
  }

  const command = getCommand(commandName);

  if (!command) {
    console.error(`Unknown command: ${commandName}\n`);
    console.error(formatHelp(commands));
    return 1;
  }

  const result = await command.run({
    cwd: process.cwd(),
    args
  });

  const output = formatResult(result.summary, result.nextStep, result.ok);

  if (result.ok) {
    console.log(output);
    return 0;
  }

  console.error(output);
  return 1;
}

const exitCode = await main(process.argv.slice(2));
process.exit(exitCode);

