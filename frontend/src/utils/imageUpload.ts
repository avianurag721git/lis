import { httpClient } from "../services/http";

export const uploadImageFile = async (
  endpoint: string,
  file: File
): Promise<{ url: string; provider: string }> => {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.readAsDataURL(file);
  });
  const { data } = await httpClient.post<{ url?: string; provider?: string; data?: { url: string; provider: string } }>(
    endpoint,
    { dataUrl, filename: file.name }
  );
  if (data.url) {
    return { url: data.url, provider: data.provider ?? "catbox" };
  }
  if (data.data?.url) {
    return data.data;
  }
  throw new Error("Image upload failed");
};
