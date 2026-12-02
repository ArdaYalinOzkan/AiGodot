const $ = (id) => document.getElementById(id);
const say = (t) => ($("msg").textContent = t);

function renderTree(nodes) {
  const ul = $("tree");
  ul.textContent = "";
  for (const n of nodes) {
    const depth = n.parent === null ? 0 : n.path.split("/").length;
    const li = document.createElement("li");
    li.style.marginLeft = depth * 14 + "px";
    li.textContent = n.name;
    const t = document.createElement("span");
    t.className = "type";
    t.textContent = n.type ?? "(instance)";
    li.append(t);
    ul.append(li);
  }
}

$("open").onclick = async () => {
  try {
    const p = await window.studio.openProject();
    if (!p) return;
    $("pname").textContent = p.name ?? p.dir;
    const ul = $("scenes");
    ul.textContent = "";
    for (const s of p.scenes) {
      const li = document.createElement("li");
      li.className = "pick";
      li.textContent = s.replace("res://", "");
      li.onclick = async () => renderTree(await window.studio.loadScene(s));
      ul.append(li);
    }
    if (p.recoveries.length) say(`${p.recoveries.length} scene(s) have a recovery copy.`);
  } catch (e) { say(String(e.message ?? e)); }
};

$("apply").onclick = async () => {
  try {
    const sec = $("autosave").value.trim();
    await window.studio.setAutosave(sec ? Number(sec) : null);
    const gp = $("godot").value.trim();
    if (gp) {
      const to = Number($("gto").value);
      if (!(to > 0)) return say("Enter a timeout for Godot.");
      const v = await window.studio.godotVersion(gp, to);
      say(v ? `Godot ${v.raw}\nTarget ${v.target}: ${v.matchesTarget ? "matches" : "DOES NOT match"}` : "Could not read the version.");
    } else say("Settings applied.");
  } catch (e) { say(String(e.message ?? e)); }
};
