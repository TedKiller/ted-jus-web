import json
import os
import re
from pathlib import Path

CFL_ROOT = Path(r"C:\Users\Home\.gemini\config\plugins\claude-for-legal")
OUT_DIR = Path(__file__).resolve().parent.parent / "resources" / "legal-catalog"

AREA_META = {
    "commercial-legal": {
        "name": "Contratos Comerciais",
        "enName": "Commercial Contracts",
        "hasWorkspace": True,
        "accent": "#00E5FF",
    },
    "litigation-legal": {
        "name": "Contencioso e Litígios",
        "enName": "Litigation",
        "hasWorkspace": True,
        "accent": "#00E5FF",
    },
    "employment-legal": {
        "name": "Trabalhista",
        "enName": "Employment",
        "hasWorkspace": True,
        "accent": "#D4FF00",
    },
    "corporate-legal": {
        "name": "Societário e M&A",
        "enName": "Corporate & M&A",
        "hasWorkspace": True,
        "accent": "#00E5FF",
    },
    "ip-legal": {
        "name": "Propriedade Intelectual",
        "enName": "Intellectual Property",
        "hasWorkspace": True,
        "accent": "#D4FF00",
    },
    "privacy-legal": {
        "name": "Privacidade e Proteção de Dados",
        "enName": "Privacy & Data Protection",
        "hasWorkspace": True,
        "accent": "#00E5FF",
    },
    "ai-governance-legal": {
        "name": "Governança de IA",
        "enName": "AI Governance",
        "hasWorkspace": True,
        "accent": "#D4FF00",
    },
    "regulatory-legal": {
        "name": "Regulatório e Compliance",
        "enName": "Regulatory & Compliance",
        "hasWorkspace": True,
        "accent": "#00E5FF",
    },
    "product-legal": {
        "name": "Direito de Produto",
        "enName": "Product Counsel",
        "hasWorkspace": True,
        "accent": "#D4FF00",
    },
    "legal-clinic": {
        "name": "Clínica Jurídica",
        "enName": "Legal Clinic",
        "hasWorkspace": False,
        "accent": "#00E5FF",
    },
    "law-student": {
        "name": "Estudante de Direito",
        "enName": "Law Student",
        "hasWorkspace": False,
        "accent": "#D4FF00",
    },
    "legal-builder-hub": {
        "name": "Hub de Skills Jurídicas",
        "enName": "Legal Builder Hub",
        "hasWorkspace": False,
        "accent": "#00E5FF",
    },
    "complementary-plugins": {
        "name": "Skills Complementares",
        "enName": "Complementary Plugins",
        "hasWorkspace": False,
        "accent": "#F5A623",
    },
}

EXPLICIT_AREA_OVERRIDES = {
    "investigation-memo": "employment-legal",
    "investigation-query": "employment-legal",
    "investigation-summary": "employment-legal",
    "form-generation": "legal-clinic",
    "plain-language-letters": "legal-clinic",
}

COMPLEMENTARY_SKILLS = [
    ("hipaa-compliance", Path(r"C:\Users\Home\.gemini\config\plugins\ecc\skills\hipaa-compliance\SKILL.md")),
    ("healthcare-phi-compliance", Path(r"C:\Users\Home\.gemini\config\plugins\ecc\skills\healthcare-phi-compliance\SKILL.md")),
    ("customs-trade-compliance", Path(r"C:\Users\Home\.gemini\config\plugins\ecc\skills\customs-trade-compliance\SKILL.md")),
    ("scientific-db-uspto-database", Path(r"C:\Users\Home\.gemini\config\plugins\ecc\skills\scientific-db-uspto-database\SKILL.md")),
    ("document-to-action-items", Path(r"C:\Users\Home\.gemini\config\plugins\hermes-agent\skills\document-to-action-items\SKILL.md")),
    ("pdf", Path(r"C:\Users\Home\.gemini\config\plugins\hermes-agent\skills\pdf\SKILL.md")),
    ("microsoft-office", Path(r"C:\Users\Home\.gemini\config\plugins\hermes-agent\skills\microsoft-office\SKILL.md")),
    ("grounded-citations", Path(r"C:\Users\Home\.gemini\config\plugins\hermes-agent\skills\grounded-citations\SKILL.md")),
]

AGENT_AREA_MAP = {
    "deal-debrief": "commercial-legal",
    "playbook-monitor": "commercial-legal",
    "renewal-watcher": "commercial-legal",
    "dataroom-watcher": "corporate-legal",
    "docket-watcher": "litigation-legal",
    "ip-renewal-watcher": "ip-legal",
    "launch-watcher": "product-legal",
    "leave-tracker": "employment-legal",
    "reg-change-monitor": "regulatory-legal",
    "registry-sync": "legal-builder-hub",
}


def parse_frontmatter(raw: str) -> tuple[dict, str]:
    if not raw.startswith("---"):
        return {}, raw
    parts = raw.split("---", 2)
    if len(parts) < 3:
        return {}, raw
    fm_text = parts[1]
    body = parts[2].lstrip("\r\n")
    meta: dict[str, str] = {}
    current_key = None
    multiline_buf: list[str] = []

    def flush():
        nonlocal current_key, multiline_buf
        if current_key is not None:
            meta[current_key] = " ".join(s.strip() for s in multiline_buf if s.strip()).strip('"\'')
        current_key = None
        multiline_buf = []

    for line in fm_text.splitlines():
        m = re.match(r"^([a-zA-Z0-9_-]+):\s*(.*)$", line)
        if m:
            flush()
            key, val = m.group(1), m.group(2).strip()
            if val in (">", "|", ">-", "|-"):
                current_key = key
                multiline_buf = []
            else:
                meta[key] = val.strip('"\'')
        elif current_key is not None and (line.startswith(" ") or line.startswith("\t") or line.strip() == ""):
            multiline_buf.append(line)
    flush()
    return meta, body


def infer_area(skill_id: str, raw: str, desc: str) -> str:
    if skill_id in EXPLICIT_AREA_OVERRIDES:
        return EXPLICIT_AREA_OVERRIDES[skill_id]
    for area in AREA_META:
        if area == "complementary-plugins":
            continue
        if skill_id.startswith(f"{area}-"):
            return area
    m = re.search(r"claude-for-legal/([a-z0-9-]+)/", raw)
    if m and m.group(1) in AREA_META:
        return m.group(1)
    m2 = re.search(r"\[([a-z-]+-legal|law-student|legal-clinic|legal-builder-hub)\]", desc)
    if m2 and m2.group(1) in AREA_META:
        return m2.group(1)
    return "legal-clinic"


def load_skill_references(skill_dir: Path) -> list[dict]:
    refs = []
    ref_root = skill_dir / "references"
    if ref_root.exists():
        for p in sorted(ref_root.rglob("*")):
            if p.is_file():
                refs.append({
                    "path": p.relative_to(skill_dir).as_posix(),
                    "content": p.read_text(encoding="utf-8", errors="ignore")[:24000],
                })
    return refs


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    skills = []
    skills_dir = CFL_ROOT / "skills"
    for item in sorted(skills_dir.iterdir()):
        if not item.is_dir():
            continue
        md_path = item / "SKILL.md"
        if not md_path.exists():
            continue
        raw = md_path.read_text(encoding="utf-8", errors="ignore")
        fm, body = parse_frontmatter(raw)
        skill_id = item.name
        desc = fm.get("description", "").strip()
        area = infer_area(skill_id, raw, desc)
        skills.append({
            "id": skill_id,
            "name": fm.get("name", skill_id),
            "area": area,
            "areaLabel": AREA_META[area]["name"],
            "description": desc,
            "argumentHint": fm.get("argument-hint", ""),
            "userInvocable": fm.get("user-invocable", "true").lower() != "false",
            "source": "claude-for-legal",
            "instructions": body,
            "references": load_skill_references(item),
        })

    for skill_id, md_path in COMPLEMENTARY_SKILLS:
        raw = md_path.read_text(encoding="utf-8", errors="ignore")
        fm, body = parse_frontmatter(raw)
        skills.append({
            "id": skill_id,
            "name": fm.get("name", skill_id),
            "area": "complementary-plugins",
            "areaLabel": AREA_META["complementary-plugins"]["name"],
            "description": fm.get("description", "").strip(),
            "argumentHint": fm.get("argument-hint", ""),
            "userInvocable": True,
            "source": md_path.parts[-4] if len(md_path.parts) >= 4 else "plugin",
            "instructions": body,
            "references": load_skill_references(md_path.parent),
        })

    agents = []
    for af in sorted((CFL_ROOT / "agents").glob("*.md")):
        raw = af.read_text(encoding="utf-8", errors="ignore")
        fm, body = parse_frontmatter(raw)
        agent_id = af.stem
        area = AGENT_AREA_MAP.get(agent_id, "commercial-legal")
        agents.append({
            "id": agent_id,
            "name": fm.get("name", agent_id),
            "area": area,
            "areaLabel": AREA_META[area]["name"],
            "description": fm.get("description", "").strip(),
            "instructions": body,
        })

    profiles = []
    for pd in sorted((CFL_ROOT / "profiles").iterdir()):
        if not pd.is_dir():
            continue
        cmd = pd / "CLAUDE.md"
        if cmd.exists():
            area = pd.name
            profiles.append({
                "area": area,
                "areaLabel": AREA_META.get(area, {}).get("name", area),
                "hasWorkspace": AREA_META.get(area, {}).get("hasWorkspace", False),
                "templateMarkdown": cmd.read_text(encoding="utf-8", errors="ignore"),
            })

    shared_templates = {}
    ref_dir = CFL_ROOT / "references"
    if ref_dir.exists():
        for rf in sorted(ref_dir.glob("*.md")):
            shared_templates[rf.name] = rf.read_text(encoding="utf-8", errors="ignore")

    catalog = {
        "version": "1.0.2",
        "areas": AREA_META,
        "counts": {
            "coreLegalSkills": sum(1 for s in skills if s["source"] == "claude-for-legal"),
            "complementarySkills": sum(1 for s in skills if s["source"] != "claude-for-legal"),
            "totalSkills": len(skills),
            "totalAgents": len(agents),
            "totalProfiles": len(profiles),
        },
        "skills": skills,
        "agents": agents,
        "profiles": profiles,
        "sharedTemplates": shared_templates,
    }

    out_file = OUT_DIR / "catalog.json"
    out_file.write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {out_file} -> {catalog['counts']}")


if __name__ == "__main__":
    main()
