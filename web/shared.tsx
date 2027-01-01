import React, { useRef, useEffect } from "react";
import { X } from "lucide-react";
export const desktop =
  document.querySelector<HTMLMetaElement>("meta[name=skillx]")!.content ===
  "desktop";
const token =
  location.hash.slice(1) || sessionStorage.getItem("skillx.session") || "";
if (location.hash) {
  sessionStorage.setItem("skillx.session", token);
  history.replaceState(null, "", "/");
}
export async function api(endpoint: string, obj: unknown = {}) {
  if (!token)
    throw new Error("请从 skillX 桌面应用或启动终端中显示的完整链接打开。");
  const res = await fetch("/api/" + endpoint, {
    method: "POST",
    headers: {
      "Content-Type":
        obj instanceof Blob ? "application/octet-stream" : "application/json",
      "X-SkillX": token,
    },
    body: obj instanceof Blob ? obj : JSON.stringify(obj),
  });
  if (!res.ok) throw new Error((await res.json()).error || "请求失败");
  return ["download", "backup/export", "backup/open"].includes(endpoint)
    ? res.blob()
    : res.json();
}
export function Dialog({
  children,
  close,
  label,
}: {
  children: React.ReactNode;
  close: () => void;
  label: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      aria-label={label}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal">
        <button className="bare close" aria-label="关闭" onClick={close}>
          <X size={20} />
        </button>
        {children}
      </div>
    </dialog>
  );
}
if (desktop)
  document.addEventListener("click", (event) => {
    const a = (event.target as Element)?.closest("a");
    if (a && a.target === "_blank") {
      event.preventDefault();
      if (a.origin === "https://github.com")
        void api("github", { url: a.href });
    }
  });
