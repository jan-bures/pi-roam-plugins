// A repository whose branch is 2 commits ahead of its upstream and 1 behind, with uncommitted changes: +3 −1 in 2 files.
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const WHO = ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false"];

export function git(folder: string, ...args: readonly string[]): void {
	execFileSync("git", [...WHO, ...args], { cwd: folder, stdio: "pipe" });
}

export async function repositoryIn(folder: string): Promise<string> {
	await mkdir(folder, { recursive: true });
	const commit = async (name: string, text: string) => {
		await writeFile(join(folder, name), text);
		git(folder, "add", name);
		git(folder, "commit", "-m", name);
	};
	git(folder, "init", "-b", "main");
	await commit("first.txt", "one\ntwo\n");
	git(folder, "switch", "-c", "remote-side");
	await commit("theirs.txt", "theirs\n");
	git(folder, "switch", "main");
	git(folder, "switch", "-c", "launch-frost");
	await commit("second.txt", "a\n");
	await commit("third.txt", "b\n");
	git(folder, "branch", "--set-upstream-to=remote-side");
	await writeFile(join(folder, "first.txt"), "one\n2\n");
	await writeFile(join(folder, "new.txt"), "x\ny\n");
	return folder;
}
