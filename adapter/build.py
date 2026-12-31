"""Build a local Agent Skills tree from an unmodified cursor/plugins snapshot."""
from pathlib import Path
import hashlib
import json
import re
import stat
import subprocess
import tempfile
import tomllib
import zipfile

ROOT = Path(__file__).resolve().parent
ZH = ROOT / "zh"
AGENTS = {
    "poteto-agent": ("按主会话指定的范围实施、调查或验证 pstack 子任务。",
                     "只处理交接的工作。先读 poteto-mode/worker.md 和 poteto-mode/SKILL.md，按需阅读相关的工程原则。"),
    "comment-sicko": ("审查指定差异中的注释、绕过检查的代码和过期说明。",
                      "只读检查指定范围。保留许可、公开契约、必要的外部限制及有证据的抑制说明。逐项报告位置、理由和建议，不直接修改。"),
}


def table(name):
    result = {}
    for line in (ZH / (name + ".tsv")).read_text().splitlines():
        key, title, detail = line.split("\t")
        if key in result or not re.fullmatch("[a-z0-9]+(-[a-z0-9]+)*", key):
            raise ValueError(key)
        result[key] = (title, detail)
    return result


def save(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fetch(target):
    """Stage the upstream tree for review without executing any upstream code."""
    target.mkdir()
    with tempfile.TemporaryDirectory() as tmp:
        repo = Path(tmp) / "plugins"
        subprocess.run(["git", "clone", "--depth=1", "--filter=blob:none", "--sparse",
                        "https://github.com/cursor/plugins.git", str(repo)], check=True)
        git = ["git", "-C", str(repo)]
        subprocess.run(git + ["sparse-checkout", "set", "pstack"], check=True)
        commit = subprocess.check_output(git + ["rev-parse", "HEAD"], text=True).strip()
        archive = target / "upstream.zip"
        subprocess.run(git + ["archive", "--format=zip", "-o", str(archive), "HEAD:pstack"], check=True)
        save(target / "upstream.json", json.dumps(dict(commit=commit, sha256=digest(archive))) + "\n")
        print("上游提交", commit)


def unpack(source, target):
    lock = json.loads((source / "upstream.json").read_text())
    archive = source / "upstream.zip"
    if digest(archive) != lock["sha256"] or not re.fullmatch("[0-9a-f]{40}", lock["commit"]):
        raise ValueError("上游快照校验失败")
    with zipfile.ZipFile(archive) as z:
        for entry in z.infolist():
            name = Path(entry.filename)
            mode = entry.external_attr >> 16
            if name.is_absolute() or ".." in name.parts or stat.S_ISLNK(mode):
                raise ValueError(entry.filename)
            if entry.is_dir() or name.parts[0] not in {
                "skills", "agents", "docs", "assets", "README.md", "LICENSE", "plugin.json"
            }:
                continue
            out = target / name
            out.parent.mkdir(parents=True, exist_ok=True)
            with out.open("xb") as f:
                f.write(z.read(entry))
            out.chmod(0o755 if mode & 0o111 else 0o644)
    return lock


def replace_once(text, pattern, replacement):
    text, n = re.subn(pattern, replacement, text, flags=re.M)
    if n != 1:
        raise ValueError(f"上游结构已变，需检查适配规则 {pattern}")
    return text


def localize(name, body, mode, flows):
    if name == "poteto-mode":
        principles = body.split("## Principles\n", 1)[1].split("## Autonomy\n", 1)
        if len(principles) != 2:
            raise ValueError("工程原则索引已变化")
        save(mode / "principles.md", "# 工程原则\n" + principles[0])
        links = "\n".join(f"- [{title}](playbooks/{key}.md)　{detail}"
                          for key, (title, detail) in flows.items())
        return (ZH / "poteto-mode.md").read_text().replace("{{playbooks}}", links)
    if name in ("poteto-help", "setup-pstack"):
        return (ZH / (name + ".md")).read_text()
    body = body.replace(".cursor/skills/", ".agents/skills/")
    if name == "recall":
        body = replace_once(body, r"^Transcripts live at .*",
                            "只使用当前平台提供且在用户授权范围内的会话记录，或用户指定的导出文件。记录不可用时说明缺口，依据交接材料和当前代码还原状态。")
    if name == "arena":
        body = replace_once(body, r"^3\. Pick the runners from .*",
                            "3. 按平台约定选择至少两个独立候选，分别给出方案。单模型时明确说明。")
        body = replace_once(body, r"^After all Phase B candidates complete, .*",
                            "候选完成后，若有其他供应商的可用模型，请其只读盲评并逐条打分。否则跳过跨模型评审并说明。")
        body = body.replace("in one message with `run_in_background: true`", "using the available native tools")
    if name == "swarm":
        body = replace_once(body, r"^3\. Pick the worker model .*", "3. 按平台约定选用角色和模型，记录实际分工。")
        body = replace_once(body, r"^Spawn all N workers .*", "使用当前宿主允许的并行度，在本地隔离写入。")
        body = replace_once(body, r"^When a worker must start .*", "有分支要求时先核对起始提交。")
    return body.strip() + "\n"


def adapt_skills(target):
    skills = target / "skills"
    mode = skills / "poteto-mode"
    names, flows = table("skills"), table("playbooks")
    for files, expected in [({p.parent.name for p in skills.glob("*/SKILL.md")}, names),
                            ({p.stem for p in (mode / "playbooks").glob("*.md")}, flows)]:
        if files != expected.keys():
            raise ValueError(f"需更新中文目录 {files ^ expected.keys()}")
    for key in ("platform.md", "worker.md"):
        save(mode / key, (ZH / key).read_text())
    save(mode / "catalog.md", "# 中文技能目录\n\n" + "\n".join(
        f"- [{title} · {key}](../{key}/SKILL.md)　{detail}" for key, (title, detail) in names.items()))
    for name, (title, detail) in names.items():
        path = skills / name / "SKILL.md"
        raw = path.read_text()
        header, body = raw.removeprefix("---\n").split("\n---\n", 1)
        if f"name: {name}" not in header.splitlines():
            raise ValueError(path)
        body = localize(name, body, mode, flows)
        if re.search(r"pstack-models.mdc|claude-opus-|gemini-4-neon|claude-fable-", body):
            raise ValueError(f"仍包含平台模型配置 {name}")
        desc = f"pstack 中文版 · {title}。{detail}"
        q = lambda s: json.dumps(s, ensure_ascii=False)
        intro = ("默认使用简体中文。先读[平台约定](../poteto-mode/platform.md)，按当前宿主和用户授权执行。"
                 "下文中的 Cursor 工具、模型和发布步骤受此约定限制。\n\n")
        manual = "disable-model-invocation: true\n" if "disable-model-invocation: true" in header else ""
        save(path, f"---\nname: {name}\ndescription: {q(desc)}\n{manual}---\n\n" + intro + body)
        interface = (f"interface:\n  display_name: {q('pstack · ' + title)}\n"
                     f"  short_description: {q(desc[:64])}\n"
                     f"  default_prompt: {q('请使用 $' + name + ' 帮我完成以下任务。')}\n")
        if "disable-model-invocation: true" in header:
            interface += "policy:\n  allow_implicit_invocation: false\n"
        save(path.parent / "agents/openai.yaml", interface)
    for key, (title, detail) in flows.items():
        path = mode / "playbooks" / (key + ".md")
        text = re.sub(r"`claude-opus-[a-z0-9-]+`", "the inherited model", path.read_text())
        text = text.replace("Cursor's `/loop` command", "bounded local iterations")
        save(path, f"## {title}\n\n{detail} 按[平台约定](../platform.md)执行。"
             "委派、提交、推送、创建 PR、合并等仅在能力与授权范围内执行。\n\n" + text)
    return len(names), len(flows)


def adapt_agents(target, models):
    if set(p.stem for p in (target / "agents").glob("*.md")) != AGENTS.keys():
        raise ValueError("上游角色清单已变")
    if models["agy"] not in {"inherit", "flash", "pro"} or not re.fullmatch(r"[A-Za-z0-9_./:-]{1,128}", models["codex"]):
        raise ValueError("模型标识无效")
    for name, (desc, task) in AGENTS.items():
        prompt = ("默认使用简体中文。共享技能根目录为 ~/.agents/skills/，遵守 poteto-mode/platform.md。"
                  + task + " 不再委派，不扩大授权，报告实际验证依据和遗漏项。")
        save(target / "agents" / (name + ".md"),
             f"---\nname: {name}\ndescription: {desc}\nmodel: {models['agy']}\n---\n\n{prompt}\n")
        data = dict(name=name, description=desc, developer_instructions=prompt)
        if models["codex"] != "inherit":
            data["model"] = models["codex"]
        toml = "".join(f"{k} = {json.dumps(v, ensure_ascii=False)}\n" for k, v in data.items())
        if tomllib.loads(toml) != data:
            raise ValueError(name)
        save(target / "codex" / (name + ".toml"), toml)


def build(source, target, models):
    target.mkdir()
    lock = unpack(source, target)
    info = json.loads((target / "plugin.json").read_text())
    if info["name"] != "pstack":
        raise ValueError("插件名称不匹配")
    skills, flows = adapt_skills(target)
    adapt_agents(target, models)
    meta = dict(version=info["version"], commit=lock["commit"], skills=skills, playbooks=flows, models=models)
    save(target / "release.json", json.dumps(meta, indent=2) + "\n")
    return meta
