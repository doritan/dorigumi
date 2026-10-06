import { json, noStoreHeaders } from "../_lib/http";
import { ImageSearchFailure, recognizeImage } from "../_lib/imageSearch";
import type { BangumiEnv } from "../_lib/bangumi";
import { IMAGE_SEARCH_TYPES, MAX_IMAGE_SEARCH_BYTES, MAX_IMAGE_SEARCH_REQUEST_BYTES } from "../../src/types/imageSearch";

export const onRequestPost: PagesFunction<BangumiEnv> = async ({ request, env }) => {
  function error(message: string, status: number, code = "invalid_image") {
    return json({ error: { message, code } }, { status, headers: noStoreHeaders() });
  }
  if (Number(request.headers.get("content-length")) > MAX_IMAGE_SEARCH_REQUEST_BYTES) {
    return error("图片过大，请选择不超过 5 MB 的截图。", 413);
  }
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) {
    return error("请上传 JPG 或 PNG 截图。", 400);
  }
  let file: FormDataEntryValue | null;
  try {
    if (!request.body) return error("请选择一张截图。", 400);
    const reader = request.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    let tooLarge = false;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        tooLarge ||= size > MAX_IMAGE_SEARCH_REQUEST_BYTES;
        if (!tooLarge) chunks.push(new Uint8Array(value));
      }
    } finally {
      reader.releaseLock();
    }
    if (tooLarge) return error("图片过大，请选择不超过 5 MB 的截图。", 413);
    const form = await new Response(new Blob(chunks), { headers: { "content-type": request.headers.get("content-type")! } }).formData();
    if (form.getAll("file").length !== 1) return error("请一次选择一张截图。", 400);
    file = form.get("file");
  } catch {
    return error("无法读取上传的截图，请重新选择图片。", 400);
  }
  if (!(file instanceof Blob) || !file.size) return error("请选择一张截图。", 400);
  if (file.size > MAX_IMAGE_SEARCH_BYTES) return error("图片过大，请选择不超过 5 MB 的截图。", 413);
  if (!IMAGE_SEARCH_TYPES.some(type => type === file.type)) return error("目前支持 JPG 和 PNG 图片。", 400);
  const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const isJpeg = signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
  const isPng = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => signature[index] === byte);
  if ((file.type === "image/jpeg" && !isJpeg) || (file.type === "image/png" && !isPng)) {
    return error("图片格式与内容不符，请重新选择 JPG 或 PNG 截图。", 400);
  }
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60_000)]);
    const result = await recognizeImage(file, env, signal);
    return json({ data: result }, { headers: noStoreHeaders() });
  } catch (cause) {
    if (cause instanceof ImageSearchFailure) return error(cause.message, cause.status, cause.code);
    if (cause instanceof Error && (cause.name === "TimeoutError" || cause.name === "AbortError")) {
      return error("识别等待超时，截图已保留，请稍后重试。", 504, "timeout");
    }
    return error("识别服务连接失败，请稍后重试。", 502, "service_unavailable");
  }
};
