# Claude Pi Pipeliner

A Claude Code plugin that runs [Pipeliner](https://github.com/matrixlord/pi-pipeliner) pipelines. Pipeliner is the [pi](https://pi.dev) extension that runs multi-step LLM workflows. Type `/pipe` in Claude Code, as you do in pi, and watch the running steps and their time above the prompt.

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

Run it in the project folder that holds your `.pi/pipelines/`. The pipeline runs in the background, so you can keep talking to Claude. When it ends you see Pipeliner's report, and Claude reads it and answers.

If pi does not trust the project, Claude Code shows its folder and asks. **Trust and run** lets pi load project settings, install packages and run project code for this run only. **Cancel** does not run the pipeline. To save your choice, open pi in that folder and run `/trust`.

Press the Stop button above the prompt to cancel the pipeline. In a terminal, press Ctrl+X, then Tab, then Enter. Do not update the plugin during a pipeline: that cancels it.

`claude -p "/pipe <pipeline-name>"` waits for the pipeline and prints the report. It cannot ask, so the project must already be trusted in pi.

## How it works

`/pipe` starts your own `pi` on your computer in its [RPC mode](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md), with your settings, extensions and models, and sends it the same `/pipe` command. The plugin shows what pi sends and, at the end, Pipeliner's report, which also becomes part of the Claude conversation.

Errors in a pipeline, or about a missing Pipeliner step type, come from pi and are shown as they are. The plugin itself only reports when pi or Pipeliner is missing, when the project folder moves before you trust it, or when pi stops before the pipeline ends.

The Claude app pauses a hidden session that has been idle for 30 minutes, which would cancel the pipeline. The app does not do this while a background task runs, so the plugin starts one that waits for pi to end.

The app also restarts itself to update when nobody uses it, which would cancel the pipeline too. It expects background commands to survive that, so the plugin also keeps a Monitor running, which the app waits for.

The plugin sends nothing over the network itself. Your pipelines do what they do in pi.

## Development

```bash
claude plugin validate .
claude plugin test .
```
