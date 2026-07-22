let uploadedFiles = [];
let processedImages = [];
let logoFiles = [];
let uploadedLogoPaths = [];

const uploadArea = document.getElementById('uploadArea');
const fileInput = document.getElementById('fileInput');
const logoInput = document.getElementById('logoInput');
const previewPanel = document.getElementById('previewPanel');
const previewGrid = document.getElementById('previewGrid');
const uploadCount = document.getElementById('uploadCount');
const resultsPanel = document.getElementById('resultsPanel');
const resultsContainer = document.getElementById('resultsContainer');
const loadingOverlay = document.getElementById('loadingOverlay');
const processBtn = document.getElementById('processBtn');

const SETTINGS_KEY = 'pixelcraft_settings';

function loadSettings() {
   try {
     const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
     if (saved.copies) document.getElementById('copyCount').value = saved.copies;
     if (saved.size) document.getElementById('outputSize').value = saved.size;
     if (saved.format) document.getElementById('outputFormat').value = saved.format;
     if (saved.removeBg !== undefined) document.getElementById('removeBg').checked = saved.removeBg;
   } catch (e) {
     console.error('Failed to load settings', e);
   }
 }
  
  function saveSettings() {
    try {
      const settings = {
        copies: document.getElementById('copyCount').value,
        size: document.getElementById('outputSize').value,
        format: document.getElementById('outputFormat').value,
        removeBg: document.getElementById('removeBg').checked
      };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (e) {
      console.error('Failed to save settings', e);
    }
  }

function changeCopies(delta) {
  const input = document.getElementById('copyCount');
  const newVal = Math.max(1, Math.min(10, parseInt(input.value) + delta));
  input.value = newVal;
  saveSettings();
}

document.getElementById('copyCount').addEventListener('change', saveSettings);
document.getElementById('outputSize').addEventListener('change', saveSettings);
document.getElementById('outputFormat').addEventListener('change', saveSettings);
document.getElementById('removeBg').addEventListener('change', saveSettings);

uploadArea.addEventListener('dragover', (e) => {
  e.preventDefault();
  uploadArea.classList.add('dragover');
});

uploadArea.addEventListener('dragleave', () => {
  uploadArea.classList.remove('dragover');
});

uploadArea.addEventListener('drop', (e) => {
  e.preventDefault();
  uploadArea.classList.remove('dragover');
  const files = Array.from(e.dataTransfer.files).filter(file => file.type.startsWith('image/'));
  if (files.length > 0) addFiles(files);
});

uploadArea.addEventListener('click', (e) => {
  if (e.target.tagName !== 'BUTTON') {
    fileInput.click();
  }
});

fileInput.addEventListener('change', (e) => {
  const files = Array.from(e.target.files);
  if (files.length > 0) addFiles(files);
  fileInput.value = '';
});

logoInput.addEventListener('change', async (e) => {
  const files = Array.from(e.target.files);
  if (files.length === 0) return;
  
  const formData = new FormData();
  files.forEach(file => formData.append('logos', file));
  
  try {
    const response = await fetch('/upload-logos', {
      method: 'POST',
      body: formData,
      credentials: 'include'
    });
    
    const data = await response.json();
    if (data.success) {
      uploadedLogoPaths = [...new Set([...uploadedLogoPaths, ...data.logos])];
      renderLogoPreviews();
    } else {
      alert('Logo upload failed: ' + data.error);
    }
  } catch (error) {
    alert('Logo upload failed: ' + error.message);
  }
  
  logoInput.value = '';
});

function renderLogoPreviews() {
  const container = document.getElementById('logoPreviewRow');
  container.innerHTML = '';
  
  uploadedLogoPaths.forEach((logoPath, index) => {
    const wrapper = document.createElement('div');
    wrapper.style.position = 'relative';
    wrapper.style.display = 'inline-block';
    
    const img = document.createElement('img');
    img.src = logoPath;
    
    const removeBtn = document.createElement('button');
    removeBtn.textContent = '×';
    removeBtn.style.cssText = 'position:absolute;top:-6px;right:-6px;background:var(--danger);color:white;border:none;border-radius:50%;width:18px;height:18px;font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;line-height:1;';
    removeBtn.onclick = () => {
      uploadedLogoPaths.splice(index, 1);
      renderLogoPreviews();
    };
    
    wrapper.appendChild(img);
    wrapper.appendChild(removeBtn);
    container.appendChild(wrapper);
  });
  
  container.style.display = uploadedLogoPaths.length > 0 ? 'flex' : 'none';
}

function clearLogos() {
  uploadedLogoPaths = [];
  renderLogoPreviews();
}

function addFiles(files) {
  files.forEach(file => {
    const reader = new FileReader();
    reader.onload = (e) => {
      uploadedFiles.push({
        id: Date.now() + Math.random(),
        file: file,
        preview: e.target.result,
        name: file.name
      });
      renderPreviews();
    };
    reader.readAsDataURL(file);
  });
}

function renderPreviews() {
  if (uploadedFiles.length === 0) {
    previewPanel.style.display = 'none';
    return;
  }
  
  previewPanel.style.display = 'block';
  uploadCount.textContent = uploadedFiles.length;
  previewGrid.innerHTML = '';
  
  uploadedFiles.forEach((fileData, index) => {
    const card = document.createElement('div');
    card.className = 'preview-card';
    card.innerHTML = `
      <img src="${fileData.preview}" alt="${fileData.name}">
      <div class="file-name" title="${fileData.name}">${fileData.name}</div>
      <button class="remove-btn" onclick="removeFile(${index})">×</button>
    `;
    previewGrid.appendChild(card);
  });
}

function removeFile(index) {
  uploadedFiles.splice(index, 1);
  renderPreviews();
}

function clearAll() {
  uploadedFiles = [];
  processedImages = [];
  renderPreviews();
  resultsPanel.style.display = 'none';
  resultsContainer.innerHTML = '';
}

async function processImages() {
  if (uploadedFiles.length === 0) {
    alert('Please upload at least one image');
    return;
  }
  
  const copiesPerImage = parseInt(document.getElementById('copyCount').value) || 1;
  const outputSize = parseInt(document.getElementById('outputSize').value) || 1000;
  const outputFormat = document.getElementById('outputFormat').value;
  const removeBg = document.getElementById('removeBg').checked;
  
  saveSettings();
  
  loadingOverlay.style.display = 'flex';
  processBtn.disabled = true;
  
  try {
    const formData = new FormData();
    uploadedFiles.forEach(fileData => {
      formData.append('images', fileData.file);
    });
    formData.append('copies', copiesPerImage);
    formData.append('size', outputSize);
    formData.append('format', outputFormat);
    formData.append('removeBg', removeBg ? 'true' : 'false');
    formData.append('overlayText', document.getElementById('overlayText').value || '');
    
    uploadedLogoPaths.forEach(path => {
      formData.append('logos', path);
    });
    
    const response = await fetch('/upload', {
      method: 'POST',
      body: formData,
      credentials: 'include'
    });
    
    if (!response.ok) {
      let errorMsg = 'Processing failed';
      try {
        const errData = await response.json();
        errorMsg = errData.error || errorMsg;
      } catch (e) {
        errorMsg = `Server error (${response.status})`;
      }
      throw new Error(errorMsg);
    }
    
    const data = await response.json();
    
    if (data.success) {
      processedImages = data.images;
      renderResults();
      resultsPanel.style.display = 'block';
      resultsPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  } catch (error) {
    console.error('Error:', error);
    alert('Failed to process images: ' + error.message);
  } finally {
    loadingOverlay.style.display = 'none';
    processBtn.disabled = false;
  }
}

function renderResults() {
  resultsContainer.innerHTML = '';
  
  processedImages.forEach(imageGroup => {
    const group = document.createElement('div');
    group.className = 'result-group';
    
    const header = document.createElement('div');
    header.className = 'result-group-header';
    header.innerHTML = `
      <div class="result-group-title">${imageGroup.originalName}</div>
      <div class="result-group-meta">${imageGroup.copies.length} variant${imageGroup.copies.length > 1 ? 's' : ''}</div>
    `;
    group.appendChild(header);
    
    const grid = document.createElement('div');
    grid.className = 'result-grid';
    
    imageGroup.copies.forEach(copy => {
      const card = document.createElement('div');
      card.className = 'result-card';
      
      card.innerHTML = `
        <img src="${copy.url}" alt="Copy ${copy.copyNumber}">
        <div class="result-card-footer">
          <div class="color-indicator">
            <div class="color-dot" style="background-color: ${copy.backgroundColor}"></div>
            <span>${copy.backgroundColor}</span>
          </div>
          <div class="copy-label">Copy ${copy.copyNumber}</div>
        </div>
      `;
      
      grid.appendChild(card);
    });
    
    group.appendChild(grid);
    resultsContainer.appendChild(group);
  });
}

function getContrastColor(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return '#000000';
  const brightness = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
  return brightness > 128 ? '#000000' : '#ffffff';
}

function hexToRgb(hex) {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16)
  } : null;
}

function downloadAll() {
  if (processedImages.length === 0) {
    alert('No processed images to download');
    return;
  }
  
  processedImages.forEach(imageGroup => {
    imageGroup.copies.forEach(copy => {
      setTimeout(() => {
        const link = document.createElement('a');
        link.href = copy.url;
        link.download = copy.filename;
        link.click();
      }, 150);
    });
  });
}

async function downloadZip() {
  if (processedImages.length === 0) {
    alert('No processed images to download');
    return;
  }
  
  try {
    const JSZip = (await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm')).default;
    const zip = new JSZip();
    const folder = zip.folder('processed-images');
    
    for (const imageGroup of processedImages) {
      for (const copy of imageGroup.copies) {
        const response = await fetch(copy.url);
        const blob = await response.blob();
        folder.file(copy.filename, blob);
      }
    }
    
    const content = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(content);
    const link = document.createElement('a');
    link.href = url;
    link.download = `pixelcraft-${Date.now()}.zip`;
    link.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    console.error('ZIP download error:', error);
    alert('Failed to create ZIP. Please use Download All instead.');
  }
}

async function showHistory() {
  const historyPanel = document.getElementById('historyPanel');
  const historyContainer = document.getElementById('historyContainer');
  
  historyPanel.style.display = 'block';
  historyContainer.innerHTML = '<p style="text-align:center;padding:2rem;">Loading...</p>';
  
  try {
    const response = await fetch('/api/history', {
      method: 'GET',
      credentials: 'include'
    });
    if (!response.ok) throw new Error('Failed to load history');
    
    const data = await response.json();
    renderHistory(data.history || []);
  } catch (error) {
    historyContainer.innerHTML = `<p style="text-align:center;padding:2rem;color:var(--danger);">Failed to load history: ${error.message}</p>`;
  }
}

function renderHistory(history) {
  const historyContainer = document.getElementById('historyContainer');
  
  if (history.length === 0) {
    historyContainer.innerHTML = '<p style="text-align:center;padding:2rem;color:var(--text-secondary);">No previous work yet</p>';
    return;
  }
  
  historyContainer.innerHTML = '';
  
  const toolbar = document.createElement('div');
  toolbar.className = 'history-toolbar';
  toolbar.innerHTML = `
    <label class="select-all-label">
      <input type="checkbox" id="selectAllHistory" onchange="toggleSelectAll()">
      <span>Select All</span>
    </label>
    <button class="btn-danger" id="deleteSelectedBtn" onclick="deleteSelectedHistory()" disabled>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="3 6 5 6 21 6"/>
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
      </svg>
      Delete Selected
    </button>
  `;
  historyContainer.appendChild(toolbar);
  
  const list = document.createElement('div');
  list.className = 'history-list';
  
  history.forEach(item => {
    const entry = document.createElement('div');
    entry.className = 'history-entry';
    
    const date = new Date(item.created_at).toLocaleString();
    const results = JSON.parse(item.results);
    const totalImages = results.reduce((sum, r) => sum + r.copies.length, 0);
    
    entry.innerHTML = `
      <div class="history-checkbox">
        <input type="checkbox" class="history-item-checkbox" value="${item.id}" onchange="updateDeleteButton()">
      </div>
      <div class="history-info">
        <div class="history-title">${item.original_name}</div>
        <div class="history-meta">
          <span class="badge">${item.copies_count} copies</span>
          <span class="badge">${item.output_size}px</span>
          <span class="badge">${item.format.toUpperCase()}</span>
          <span class="badge">${totalImages} images</span>
        </div>
        <div class="history-date">${date}</div>
      </div>
    `;
    
    list.appendChild(entry);
  });
  
  historyContainer.appendChild(list);
}

function toggleSelectAll() {
  const selectAll = document.getElementById('selectAllHistory').checked;
  document.querySelectorAll('.history-item-checkbox').forEach(cb => cb.checked = selectAll);
  updateDeleteButton();
}

function updateDeleteButton() {
  const checked = document.querySelectorAll('.history-item-checkbox:checked').length;
  const btn = document.getElementById('deleteSelectedBtn');
  btn.disabled = checked === 0;
  btn.textContent = checked > 0 ? `Delete Selected (${checked})` : 'Delete Selected';
}

async function deleteSelectedHistory() {
  const checkboxes = document.querySelectorAll('.history-item-checkbox:checked');
  if (checkboxes.length === 0) {
    alert('Please select at least one item to delete');
    return;
  }
  
  const ids = Array.from(checkboxes).map(cb => parseInt(cb.value));
    
  if (!confirm(`Are you sure you want to delete ${ids.length} item(s)? This cannot be undone.`)) {
    return;
  }
  
  try {
    const response = await fetch('/api/history', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
      credentials: 'include'
    });
    
    if (!response.ok) {
      const err = await response.json();
      throw new Error(err.error || 'Failed to delete');
    }
    
    showHistory();
  } catch (error) {
    alert('Delete failed: ' + error.message);
  }
}

function closeHistory() {
  document.getElementById('historyPanel').style.display = 'none';
}

async function handleLogout() {
  try {
    await fetch('/api/logout', { method: 'POST', credentials: 'include' });
  } catch (error) {
    console.error('Logout error:', error);
  }
  window.location.href = '/';
}

async function checkAuth() {
  try {
    const response = await fetch('/api/me', { credentials: 'include' });
    const data = await response.json();
    
    if (data.authenticated) {
      const userInfo = document.getElementById('userInfo');
      const userNameDisplay = document.getElementById('userNameDisplay');
      userInfo.style.display = 'flex';
      userNameDisplay.textContent = data.user.name || data.user.email;
    } else {
      window.location.href = '/';
    }
  } catch (error) {
    console.error('Auth check failed:', error);
    window.location.href = '/';
  }
}

checkAuth();
loadSettings();
