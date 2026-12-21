const size = {
  name: "size",
  type: "object",
  required: true,
  fields: [
    { name: "width", type: "number", required: true, desc: "px" },
    { name: "height", type: "number", required: true, desc: "px" },
  ],
}

export const fileEndpoint = {
  id: "E-13",
  method: "GET",
  path: "/files/{id}",
  component: "api",
  summary: "ファイルの種類に応じて、画像・動画・音声のいずれかの情報を返します。",
  auth: "Authorization ヘッダー（Bearer トークン）",
  cache: "ブラウザに 60 秒間保存",
  requestNoBody: true,
  request: [{ name: "id", type: "string", required: true, desc: "ファイルの ID", in: "path" }],
  response: {
    status: "200",
    example: { data: { file: { kind: "image", id: "file_42", format: "jpeg", size: { width: 1920, height: 1080 } } } },
    fields: [
      {
        name: "data",
        type: "Data",
        required: true,
        fields: [
          {
            name: "file",
            type: "FileResponse",
            required: true,
            desc: "種類ごとに異なるファイル情報。",
            union: {
              name: "FileResponse",
              discriminator: "kind",
              common: [{ name: "id", type: "string", required: true }],
              variants: [
                {
                  value: "image",
                  fields: [{ name: "format", type: "string", required: true, values: ["jpeg", "png"] }, size],
                  example: { kind: "image", id: "file_42", format: "jpeg", size: { width: 1920, height: 1080 } },
                },
                {
                  value: "video",
                  fields: [
                    { name: "format", type: "string", required: true, values: ["mp4", "webm"] },
                    size,
                    { name: "durationMs", type: "number", required: true, desc: "再生時間（ms）" },
                    { name: "posterUrl", type: "string", required: false, desc: "プレビュー画像" },
                  ],
                  example: { kind: "video", id: "file_43", format: "mp4", size: { width: 1920, height: 1080 }, durationMs: 24000, posterUrl: "/media/43.jpg" },
                },
                {
                  value: "audio",
                  fields: [
                    { name: "format", type: "string", required: true, values: ["aac", "flac"] },
                    { name: "durationMs", type: "number", required: true, desc: "再生時間（ms）" },
                    { name: "sampleRate", type: "number", required: true, desc: "Hz" },
                  ],
                  example: { kind: "audio", id: "file_44", format: "aac", durationMs: 24000, sampleRate: 48000 },
                },
              ],
            },
          },
        ],
      },
    ],
  },
}
