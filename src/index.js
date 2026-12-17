<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SmartYP-Portal</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 720px; margin: 40px auto; padding: 0 20px; background: #f8fafc; color: #0f172a; }
    .card { background: white; padding: 24px; border-radius: 12px; box-shadow: 0 2px 8px rgba(0,0,0,0.06); margin-bottom: 24px; }
    h1 { margin-top: 0; font-size: 1.5rem; }
    .upload-row { display: flex; gap: 12px; align-items: center; }
    button { background: #2563eb; color: white; border: none; padding: 10px 18px; border-radius: 8px; cursor: pointer; font-weight: 600; }
    button:disabled { background: #94a3b8; cursor: not-allowed; }
    .del-btn { background: #ef4444; padding: 6px 12px; font-size: 0.8rem; margin-left: 12px; }
    .del-btn:hover { background: #dc2626; }
    ul { list-style: none; padding: 0; margin: 0; }
    li { display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid #e2e8f0; }
    li:last-child { border-bottom: none; }
    a { color: #2563eb; text-decoration: none; font-weight: 500; }
    a:hover { text-decoration: underline; }
    .right-col { display: flex; align-items: center; }
    .date { font-size: 0.85rem; color: #64748b; }
  </style>
</head>
<body>
  <div class="card">
    <h1>SmartYP-Portal — Shared Files</h1>
    <form id="uploadForm" class="upload-row">
      <input type="file" id="fileInput" required />
      <button type="submit" id="uploadBtn">Upload / Replace File</button>
    </form>
    <p id="status" style="margin-bottom: 0; font-size: 0.9rem; color: #475569;"></p>
  </div>

  <div class="card">
    <h2 style="margin-top: 0; font-size: 1.15rem;">Uploaded Files (Visible to Everyone)</h2>
    <ul id="fileList">
      <li>Loading files...</li>
    </ul>
  </div>

  <script>
    const CHUNK_SIZE = 300 * 1024;
    const fileList = document.getElementById("fileList");
    const uploadForm = document.getElementById("uploadForm");
    const fileInput = document.getElementById("fileInput");
    const uploadBtn = document.getElementById("uploadBtn");
    const statusText = document.getElementById("status");

    function arrayBufferToBase64(buffer) {
      const bytes = new Uint8Array(buffer);
      let binary = "";
      const step = 0x8000;
      for (let i = 0; i < bytes.length; i += step) {
        binary += String.fromCharCode(...bytes.subarray(i, i + step));
      }
      return btoa(binary);
    }

    async function deleteFile(id, name) {
      if (!confirm(`Delete "${name}"?`)) return;
      statusText.textContent = `Deleting ${name}...`;
      const res = await fetch(`/api/files/${id}`, { method: "DELETE" });
      if (res.ok) {
        statusText.textContent = `Deleted ${name}.`;
        await loadFiles();
      } else {
        statusText.textContent = "Delete failed.";
      }
    }

    async function loadFiles() {
      const res = await fetch("/api/files");
      if (!res.ok) {
        fileList.innerHTML = `<li>Error loading files: ${await res.text()}</li>`;
        return;
      }
      const files = await res.json();
      if (!files.length) {
        fileList.innerHTML = "<li>No files uploaded yet.</li>";
        return;
      }
      fileList.innerHTML = files.map(f => `
        <li>
          <a href="${f.file_url}" target="_blank" rel="noopener">${f.filename}</a>
          <div class="right-col">
            <span class="date">${new Date(f.uploaded_at).toLocaleString()}</span>
            <button type="button" class="del-btn" onclick="deleteFile(${f.id}, '${f.filename.replace(/'/g, "\\'")}')">Delete</button>
          </div>
        </li>
      `).join("");
    }

    uploadForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const file = fileInput.files[0];
      if (!file) return;

      uploadBtn.disabled = true;
      const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));

      try {
        statusText.textContent = "Starting upload...";
        const initRes = await fetch("/api/upload/init", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filename: file.name,
            contentType: file.type || "text/csv",
            totalChunks
          })
        });

        if (!initRes.ok) throw new Error(await initRes.text());
        const { fileId } = await initRes.json();

        for (let i = 0; i < totalChunks; i++) {
          const percent = Math.round(((i + 1) / totalChunks) * 100);
          statusText.textContent = `Uploading... ${percent}%`;

          const slice = file.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
          const base64Chunk = arrayBufferToBase64(await slice.arrayBuffer());

          const chunkRes = await fetch("/api/upload/chunk", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fileId, chunkIndex: i, chunkData: base64Chunk })
          });

          if (!chunkRes.ok) throw new Error(await chunkRes.text());
        }

        statusText.textContent = "Upload complete!";
        fileInput.value = "";
        await loadFiles();
      } catch (err) {
        statusText.textContent = "Upload failed: " + err.message;
      }

      uploadBtn.disabled = false;
    });

    loadFiles();
  </script>
</body>
</html>
