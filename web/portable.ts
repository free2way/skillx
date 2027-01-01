const encoder = new TextEncoder();
const magic = encoder.encode("SKILLX01");
async function keyFor(password: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function encrypt(file: Blob, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFor(password, salt);
  const body = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: magic },
    key,
    await file.arrayBuffer(),
  );
  return new Blob([magic, salt, iv, body], {
    type: "application/octet-stream",
  });
}
export async function decrypt(file: Blob, password: string) {
  if (file.size > 128 * 1024 ** 2 + 64 || file.size < 53)
    throw new Error("文件大小异常，请选择 skillX 备份");
  const data = new Uint8Array(await file.arrayBuffer());
  if (!magic.every((n, i) => n === data[i]))
    throw new Error("不支持此备份格式，请选择 .skillx 文件");
  const key = await keyFor(password, data.slice(8, 24));
  try {
    return new Blob([
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: data.slice(24, 36), additionalData: magic },
        key,
        data.subarray(36),
      ),
    ]);
  } catch {
    throw new Error("密码错误或文件已损坏，请重新输入或选择其他备份。");
  }
}
