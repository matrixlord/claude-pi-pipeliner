# Claude Pi Pipeliner

A Claude Code plugin that runs [Pipeliner](https://github.com/matrixlord/pi-pipeliner) pipelines. Pipeliner is the [pi](https://pi.dev) extension that runs multi-step LLM workflows. Type `/pipe` in Claude Code, as you do in pi, and watch the running steps and their time above the prompt:

```
Step "devback" (pipeline) – uberalles_loop 2/50 -> devback – 35m 53s
Step "backend_development" (prompt) – backend_development_loop 2/20 -> backend_development – 2m 47s
⠸  Running pipeline: uberalles
```

To write pipelines, see the [Pipeliner documentation](https://github.com/matrixlord/pi-pipeliner#readme).

## Install

Install [pi](https://pi.dev) and [Pipeliner](https://github.com/matrixlord/pi-pipeliner) first. Then, in a shell:

```bash
claude plugin install pi-pipeliner --marketplace matrixlord/claude-pi-pipeliner
```

Or in the Claude desktop app: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `matrixlord/claude-pi-pipeliner`, then **Add plugin**.

Inside Claude the plugin is named `pi-pipeliner`, because Claude Code reserves names that start with `claude-`.

## Use

```
/pipe [--debug] <pipeline-name> [your text]
```

Run it in the project folder that holds your `.pi/pipelines/`. Press Esc (or Stop) to cancel the pipeline.

## How it works

`/pipe` starts your own `pi` on your computer in its [RPC mode](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md), with your settings, extensions and models, and sends it the same `/pipe` command. The plugin shows what pi sends and ends with Pipeliner's report, which also becomes part of the Claude conversation.

Errors in a pipeline, or about a missing Pipeliner step type, come from pi and are shown as they are. The plugin itself only reports when pi or Pipeliner is missing, or when pi stops before the pipeline ends.

The plugin sends nothing over the network itself. Your pipelines do what they do in pi.

## Development

```bash
claude plugin validate .
claude plugin test .
```

Tested with Claude Code 2.1.355 and pi 1.11.0.
