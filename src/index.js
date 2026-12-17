const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    try {
      const url = new URL(request.url);

      // 1. Get list of uploaded files
      if (url.pathname === "/api/files" && request.method === "GET") {
        const { results } = await env.DB.prepare(
          "SELECT id, filename, content_type, uploaded_at FROM files ORDER BY uploaded_at DESC"
        ).all();

        const files = results.map((row) => ({
          ...row,
          file_url: `/api/download/${row.id}`,
        }));
        return Response.json(files, { headers: CORS_HEADERS });
      }

      // 2. Delete a file and its chunks
      if (url.pathname.startsWith("/api/files/") && request.method === "DELETE") {
        const id = url.pathname.split("/").pop();
        await env.DB.prepare("DELETE FROM file_chunks WHERE file_id = ?").bind(id).run();
        await env.DB.prepare("DELETE FROM files WHERE id = ?").bind(id).run();
        return Response.json({ success: true }, { headers: CORS_HEADERS });
      }

      // 3. Start upload (automatically replaces old file with same filename)
      if (url.pathname === "/api/upload/init" && request.method === "POST") {
        const { filename, contentType, totalChunks } = await request.json();

        const existing = await env.DB.prepare("SELECT id FROM files WHERE filename = ?")
          .bind(filename)
          .first();
        if (existing) {
          await env.DB.prepare("DELETE FROM file_chunks WHERE file_id = ?").bind(existing.id).run();
          await env.DB.prepare("DELETE FROM files WHERE id = ?").bind(existing.id).run();
        }

        const res = await env.DB.prepare(
          "INSERT INTO files (filename, content_type, total_chunks) VALUES (?, ?, ?)"
        )
          .bind(filename, contentType || "application/octet-stream", totalChunks)
          .run();

        return Response.json({ fileId: res.meta.last_row_id }, { headers: CORS_HEADERS });
      }

      // 4. Save each 300 KB chunk
      if (url.pathname === "/api/upload/chunk" && request.method === "POST") {
        const { fileId, chunkIndex, chunkData } = await request.json();
        await env.DB.prepare(
          "INSERT INTO file_chunks (file_id, chunk_index, chunk_data) VALUES (?, ?, ?)"
        )
          .bind(fileId, chunkIndex, chunkData)
          .run();

        return Response.json({ success: true }, { headers: CORS_HEADERS });
      }

      // 5. Download/stitch chunks back together
      if (url.pathname.startsWith("/api/download/") && request.method === "GET") {
        const id = url.pathname.split("/").pop();
        const meta = await env.DB.prepare(
          "SELECT filename, content_type, total_chunks FROM files WHERE id = ?"
        )
          .bind(id)
          .first();

        if (!meta) return new Response("File not found", { status: 404, headers: CORS_HEADERS });

        const db = env.DB;
        const stream = new ReadableStream({
          async start(controller) {
            for (let i = 0; i < meta.total_chunks; i++) {
              const chunk = await db.prepare(
                "SELECT chunk_data FROM file_chunks WHERE file_id = ? AND chunk_index = ?"
              )
                .bind(id, i)
                .first();

              if (chunk) {
                const binary = atob(chunk.chunk_data);
                const bytes = new Uint8Array(binary.length);
                for (let j = 0; j < binary.length; j++) {
                  bytes[j] = binary.charCodeAt(j);
                }
                controller.enqueue(bytes);
              }
            }
            controller.close();
          },
        });

        return new Response(stream, {
          headers: {
            ...CORS_HEADERS,
            "Content-Type": meta.content_type || "application/octet-stream",
            "Content-Disposition": `attachment; filename="${meta.filename}"`,
          },
        });
      }

      return env.ASSETS.fetch(request);
    } catch (err) {
      return new Response(err.message || "Server error", { status: 500, headers: CORS_HEADERS });
    }
  },
};
