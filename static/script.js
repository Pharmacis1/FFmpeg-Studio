let globalFiles = [];
const mediaInfoCache = {};

function getPluralFiles(n) {
    if (n % 10 === 1 && n % 100 !== 11) return 'файл';
    if (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) return 'файла';
    return 'файлов';
}

function getPluralItems(n) {
    if (n % 10 === 1 && n % 100 !== 11) return 'элемент';
    if (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) return 'элемента';
    return 'элементов';
}

function formatDuration(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
}

async function fetchStorageInfo() {
    const badge = document.getElementById('storage-info-badge');
    if (!badge) return;
    try {
        const res = await fetch('/api/storage_info');
        if (res.ok) {
            const data = await res.json();
            if (data.success) {
                badge.textContent = `Хранилище: ${data.free_gb} / ${data.total_gb} ГБ свободно`;
            }
        }
    } catch (err) {
        badge.textContent = 'Хранилище: готово';
    }
}

async function loadMediaMetadata(path) {
    if (mediaInfoCache[path]) return mediaInfoCache[path];
    try {
        const res = await fetch('/api/media_info', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path })
        });
        if (res.ok) {
            const data = await res.json();
            if (data.success && data.info) {
                mediaInfoCache[path] = data.info;
                updateFileCardMetadata(path, data.info);
                const activeTab = document.querySelector('.tab-btn.active')?.dataset.target;
                if (activeTab === 'builder') updateBuilderView();
                else if (activeTab === 'multi') updateMultiPlayer();
                return data.info;
            }
        }
    } catch (e) {}
    return null;
}

function updateFileCardMetadata(path, info) {
    document.querySelectorAll('.global-file-item').forEach(el => {
        if (el.dataset.path !== path) return;
        const resEl = el.querySelector('.global-file-res-badge');
        if (resEl && info.width && info.height) {
            resEl.textContent = `${info.width}×${info.height}`;
        }
        const badgeEl = el.querySelector('.global-file-meta-pill');
        if (badgeEl && info.is_video && info.duration) {
            badgeEl.textContent = formatDuration(info.duration);
        }
    });
}

document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));

        btn.classList.add('active');
        const targetId = btn.dataset.target;
        document.getElementById(targetId).classList.add('active');

        if (targetId === 'multi') {
            updateMultiPlayer();
        } else if (targetId === 'split') {
            generateSplitPreview();
        } else if (targetId === 'crop_images') {
            updateCropEditor();
        } else if (targetId === 'builder') {
            updateBuilderView();
        }
    });
});

async function addGlobalInputs() {
    try {
        const res = await fetch('/api/browse_multiple_inputs?type=media');
        const data = await res.json();
        if (data && data.paths && data.paths.length > 0) {
            data.paths.forEach(p => {
                if (!globalFiles.includes(p)) {
                    globalFiles.push(p);
                }
            });
            renderGlobalFiles();
            return;
        }
    } catch (err) {
        console.warn('System file dialog error, opening browser picker:', err);
    }

    const fileInput = document.getElementById('browser-file-input');
    if (fileInput) {
        fileInput.click();
    }
}

async function handleBrowserFileUpload(input) {
    if (!input.files || input.files.length === 0) return;
    const formData = new FormData();
    for (let i = 0; i < input.files.length; i++) {
        formData.append('files', input.files[i]);
    }
    input.value = '';

    const loader = document.getElementById('loader');
    if (loader) loader.style.display = 'flex';

    try {
        const res = await fetch('/api/upload_files', {
            method: 'POST',
            body: formData
        });
        const data = await res.json();
        if (data && data.paths && data.paths.length > 0) {
            data.paths.forEach(p => {
                if (!globalFiles.includes(p)) {
                    globalFiles.push(p);
                }
            });
            renderGlobalFiles();
            showMessage(`Успешно добавлено файлов: ${data.paths.length}`);
        }
    } catch (err) {
        showMessage('Ошибка при загрузке файлов: ' + err.message, true);
    } finally {
        if (loader) loader.style.display = 'none';
    }
}

// Global Drag & Drop from Windows Explorer
window.addEventListener('dragover', (e) => {
    e.preventDefault();
});
window.addEventListener('drop', async (e) => {
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        if (e.target.closest('#multi-video-container')) return;
        e.preventDefault();
        const fakeInput = { files: e.dataTransfer.files, value: '' };
        await handleBrowserFileUpload(fakeInput);
    }
});

function renderGlobalFiles() {
    const container = document.getElementById('global-files-grid');
    const emptyText = document.getElementById('global-empty-text');
    const countBadge = document.getElementById('global-files-count');

    const currentlySelected = Array.from(document.querySelectorAll('.global-file-item.selected')).map(el => el.dataset.path);

    container.innerHTML = '';
    if (countBadge) {
        countBadge.textContent = `${globalFiles.length} ${getPluralFiles(globalFiles.length)}`;
    }

    if (globalFiles.length === 0) {
        emptyText.style.display = 'block';
    } else {
        emptyText.style.display = 'none';

        globalFiles.forEach(path => {
            const item = document.createElement('div');
            item.className = 'global-file-item';

            if (currentlySelected.includes(path)) {
                item.classList.add('selected');
            }

            item.dataset.path = path;

            item.addEventListener('click', (e) => {
                if (e.target.closest('.remove-file-btn')) return;
                item.classList.toggle('selected');
                refreshDependentViews();
            });

            const thumbWrap = document.createElement('div');
            thumbWrap.className = 'global-file-thumb-wrap';

            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'remove-file-btn';
            removeBtn.innerHTML = '✕';
            removeBtn.title = 'Удалить';
            removeBtn.onclick = (e) => {
                e.stopPropagation();
                globalFiles = globalFiles.filter(p => p !== path);
                renderGlobalFiles();
                refreshDependentViews();
            };

            const isImage = /\.(jpg|jpeg|png|webp|bmp)$/i.test(path);
            const extLabel = path.split('.').pop().toUpperCase();
            const cached = mediaInfoCache[path];

            let mediaEl;
            if (isImage) {
                mediaEl = document.createElement('img');
                mediaEl.src = `/media?path=${encodeURIComponent(path)}`;
                mediaEl.className = 'global-file-video is-image';
            } else {
                mediaEl = document.createElement('video');
                mediaEl.src = `/media?path=${encodeURIComponent(path)}`;
                mediaEl.className = 'global-file-video';
                mediaEl.muted = true;
                mediaEl.addEventListener('loadeddata', () => {
                    mediaEl.currentTime = 1;
                });
            }

            const kindBadge = document.createElement('span');
            kindBadge.className = 'global-file-kind-badge';
            kindBadge.textContent = isImage ? 'Фото' : 'Видео';

            const resBadge = document.createElement('span');
            resBadge.className = 'global-file-res-badge';
            resBadge.textContent = (cached && cached.width && cached.height) ? `${cached.width}×${cached.height}` : extLabel;

            thumbWrap.appendChild(removeBtn);
            thumbWrap.appendChild(kindBadge);
            thumbWrap.appendChild(mediaEl);
            thumbWrap.appendChild(resBadge);

            const footer = document.createElement('div');
            footer.className = 'global-file-footer';

            const fileName = path.split('\\').pop().split('/').pop();
            const title = document.createElement('div');
            title.className = 'global-file-name';
            title.title = fileName;
            title.textContent = fileName;

            const metaPill = document.createElement('span');
            metaPill.className = `pill global-file-meta-pill ${isImage ? 'pill-info' : 'pill-active'}`;
            metaPill.textContent = isImage
                ? extLabel
                : (cached && cached.duration ? formatDuration(cached.duration) : 'MP4');

            footer.appendChild(title);
            footer.appendChild(metaPill);

            item.appendChild(thumbWrap);
            item.appendChild(footer);

            container.appendChild(item);

            if (!cached) {
                loadMediaMetadata(path);
            }
        });
    }

    refreshDependentViews();
}

function getSelectedFiles() {
    return Array.from(document.querySelectorAll('.global-file-item.selected')).map(el => el.dataset.path);
}

function refreshDependentViews() {
    const activeBtn = document.querySelector('.tab-btn.active');
    const activeTab = activeBtn ? activeBtn.dataset.target : 'convert';
    if (activeTab === 'multi') {
        updateMultiPlayer();
    } else if (activeTab === 'split') {
        generateSplitPreview();
    } else if (activeTab === 'crop_images') {
        updateCropEditor();
    } else if (activeTab === 'builder') {
        updateBuilderView();
    }
}

function updateMultiSyncBadge(stateLabel = null) {
    const badge = document.getElementById('multi-sync-badge');
    if (!badge) return;

    const videos = Array.from(document.querySelectorAll('.synced-video'));
    let maxDur = 0;
    let curTime = 0;
    videos.forEach(v => {
        if (v.duration && !isNaN(v.duration)) {
            maxDur = Math.max(maxDur, v.duration);
        }
        if (v.currentTime && !isNaN(v.currentTime)) {
            curTime = Math.max(curTime, v.currentTime);
        }
    });

    const prefix = stateLabel || (videos.some(v => !v.paused && !v.ended) ? 'Воспроизведение' : 'Синхронизация');
    badge.textContent = `${prefix}: ${formatDuration(curTime)} / ${formatDuration(maxDur)}`;
}

function updateMultiPlayer() {
    const container = document.getElementById('multi-video-container');
    if (!container) return;

    const selectedFiles = getSelectedFiles();
    container.innerHTML = '';

    if (selectedFiles.length === 0) {
        container.innerHTML = '<div class="crop-empty-hint" style="grid-column: 1 / -1;">Выберите медиафайлы в блоке «Исходные медиафайлы» выше для синхронного просмотра.</div>';
        updateMultiSyncBadge('Синхронизация');
        return;
    }

    selectedFiles.forEach((path, index) => {
        const fileName = path.split('\\').pop().split('/').pop();
        const isImg = /\.(jpg|jpeg|png|webp|bmp)$/i.test(path);
        const cached = mediaInfoCache[path];

        const wrapper = document.createElement('article');
        wrapper.className = 'video-wrapper';
        wrapper.draggable = true;
        wrapper.dataset.index = index;
        wrapper.dataset.path = path;

        wrapper.addEventListener('dragstart', handleDragStart);
        wrapper.addEventListener('dragover', handleDragOver);
        wrapper.addEventListener('drop', handleDrop);
        wrapper.addEventListener('dragenter', handleDragEnter);
        wrapper.addEventListener('dragleave', handleDragLeave);
        wrapper.addEventListener('dragend', handleDragEnd);

        const header = document.createElement('header');
        header.className = 'multi-card-header';
        header.innerHTML = `
            <div class="multi-card-title-wrap">
                <span class="multi-status-dot"></span>
                <span class="multi-card-name" title="${fileName}">${fileName}</span>
            </div>
            <span class="crop-dims-badge">${(cached && cached.width && cached.height) ? `${cached.width}×${cached.height}` : (isImg ? 'Фото' : 'Видео')}</span>
        `;

        const stage = document.createElement('div');
        stage.className = 'multi-stage';

        const footer = document.createElement('footer');
        footer.className = 'multi-card-footer';
        footer.innerHTML = `
            <div class="multi-progress-track">
                <div class="multi-progress-fill"></div>
            </div>
            <span class="mono multi-progress-pct" style="color: var(--on-surface-variant);">0%</span>
        `;

        const fillEl = footer.querySelector('.multi-progress-fill');
        const pctEl = footer.querySelector('.multi-progress-pct');

        if (isImg) {
            const img = document.createElement('img');
            img.src = `/media?path=${encodeURIComponent(path)}`;
            img.alt = fileName;
            stage.appendChild(img);
            fillEl.style.width = '100%';
            pctEl.textContent = 'Статика';
        } else {
            const video = document.createElement('video');
            video.src = `/media?path=${encodeURIComponent(path)}`;
            video.controls = false;
            video.className = 'synced-video';
            video.addEventListener('loadedmetadata', () => updateMultiSyncBadge());
            video.addEventListener('timeupdate', () => {
                if (video.duration > 0) {
                    const pct = Math.min(100, Math.round((video.currentTime / video.duration) * 100));
                    fillEl.style.width = `${pct}%`;
                    pctEl.textContent = `${pct}%`;
                }
                updateMultiSyncBadge();
            });
            stage.appendChild(video);
        }

        wrapper.appendChild(header);
        wrapper.appendChild(stage);
        wrapper.appendChild(footer);
        container.appendChild(wrapper);
    });

    updateMultiLayout();
    updateMultiSyncBadge();
}

function updateSplitDirectionUI() {
    const dir = document.getElementById('split-direction')?.value || 'columns';
    const title = document.getElementById('split-tab-title');
    if (title) {
        if (dir === 'rows') {
            title.innerText = 'Нарезка выбранных видео на полосы (сверху вниз)';
        } else {
            title.innerText = 'Нарезка выбранных видео на колонки (слева направо)';
        }
    }
}

function generateSplitPreview() {
    const partsCount = parseInt(document.getElementById('split-parts').value, 10);
    const direction = document.getElementById('split-direction')?.value || 'columns';
    const wrapperContainer = document.getElementById('split-videos-wrapper');
    const section = document.getElementById('split-preview-section');

    const selectedFiles = getSelectedFiles();

    if (selectedFiles.length === 0 || isNaN(partsCount) || partsCount < 2) {
        section.style.display = 'none';
        return;
    }

    section.style.display = 'flex';
    wrapperContainer.innerHTML = '';

    const flexBasis = `calc(${100 / partsCount}% - 10px)`;

    selectedFiles.forEach((inputPath) => {
        const fileBlock = document.createElement('div');
        fileBlock.dataset.path = inputPath;
        fileBlock.className = 'split-file-block';

        const title = document.createElement('h4');
        title.className = 'split-file-title';
        title.innerText = inputPath.split('\\').pop().split('/').pop();
        fileBlock.appendChild(title);

        const container = document.createElement('div');
        container.className = 'split-parts-row';

        for (let i = 0; i < partsCount; i++) {
            const wrapper = document.createElement('div');
            wrapper.className = 'split-part-wrapper';
            wrapper.style.width = flexBasis;

            const videoClipWrapper = document.createElement('div');
            videoClipWrapper.className = 'split-clip-box';

            if (direction === 'rows') {
                videoClipWrapper.style.aspectRatio = '16/5';
            } else {
                videoClipWrapper.style.aspectRatio = '5/16';
            }

            const video = document.createElement('video');
            video.src = `/media?path=${encodeURIComponent(inputPath)}`;
            video.controls = false;
            video.className = 'split-preview-video';
            video.style.position = 'absolute';

            if (direction === 'rows') {
                video.style.top = `-${i * 100}%`;
                video.style.left = '0';
                video.style.width = '100%';
                video.style.height = `${partsCount * 100}%`;
            } else {
                video.style.top = '0';
                video.style.left = `-${i * 100}%`;
                video.style.width = `${partsCount * 100}%`;
                video.style.height = '100%';
            }
            video.style.objectFit = 'cover';

            videoClipWrapper.appendChild(video);

            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'input split-part-name';
            input.value = `part${i + 1}`;

            wrapper.appendChild(videoClipWrapper);
            wrapper.appendChild(input);
            container.appendChild(wrapper);
        }

        fileBlock.appendChild(container);
        wrapperContainer.appendChild(fileBlock);
    });
}

function playAllVideos() {
    document.querySelectorAll('.synced-video').forEach(vid => vid.play());
    updateMultiSyncBadge('Воспроизведение');
}
function pauseAllVideos() {
    document.querySelectorAll('.synced-video').forEach(vid => vid.pause());
    updateMultiSyncBadge('Пауза');
}
function stopAllVideos() {
    document.querySelectorAll('.synced-video').forEach(vid => {
        vid.pause();
        vid.currentTime = 0;
    });
    document.querySelectorAll('#multi-video-container .video-wrapper').forEach(card => {
        const fill = card.querySelector('.multi-progress-fill');
        const pct = card.querySelector('.multi-progress-pct');
        if (card.querySelector('.synced-video')) {
            if (fill) fill.style.width = '0%';
            if (pct) pct.textContent = '0%';
        }
    });
    updateMultiSyncBadge('Остановлено');
}

function playSplitVideos() { document.querySelectorAll('.split-preview-video').forEach(vid => vid.play()); }
function pauseSplitVideos() { document.querySelectorAll('.split-preview-video').forEach(vid => vid.pause()); }
function stopSplitVideos() { document.querySelectorAll('.split-preview-video').forEach(vid => { vid.pause(); vid.currentTime = 0; }); }

async function browseOutputDir(inputId) {
    const res = await fetch('/api/browse_output_dir');
    const data = await res.json();
    if (data.path) {
        document.getElementById(inputId).value = data.path;
    }
}

let messageTimer = null;
function showMessage(text, isError = false, allowHtml = false) {
    const msgEl = document.getElementById('result-message');
    if (allowHtml) {
        msgEl.innerHTML = text;
    } else {
        msgEl.innerText = text;
    }
    msgEl.className = 'message ' + (isError ? 'error' : 'success');
    msgEl.style.display = 'block';
    if (messageTimer) clearTimeout(messageTimer);
    messageTimer = setTimeout(() => {
        msgEl.style.display = 'none';
    }, allowHtml ? 10000 : 5000);
}

async function startProcess(type) {
    const selectedFiles = getSelectedFiles();

    if (selectedFiles.length === 0) {
        showMessage('Выберите (выделите) хотя бы один медиафайл', true);
        return;
    }

    const dirRes = await fetch('/api/browse_output_dir');
    const dirData = await dirRes.json();
    if (!dirData.path) {
        return;
    }

    const output_dir = dirData.path;

    const loader = document.getElementById('loader');
    loader.style.display = 'flex';
    document.getElementById('result-message').style.display = 'none';

    let url = '';
    let payload = {};

    if (type === 'convert') {
        url = '/api/convert';
        const qualityPercent = parseInt(document.getElementById('conv-quality').value, 10);
        let crfValue = 22;
        if (qualityPercent >= 95) crfValue = 18;
        else if (qualityPercent >= 80) crfValue = 22;
        else if (qualityPercent >= 65) crfValue = 26;
        else if (qualityPercent >= 45) crfValue = 32;
        else crfValue = 38;

        payload = {
            inputs: selectedFiles,
            output_dir: output_dir,
            quality: crfValue,
            remove_audio: document.getElementById('conv-remove-audio').checked,
            fps: document.getElementById('conv-fps').value,
            scale: document.getElementById('conv-scale').value
        };
    } else if (type === 'split') {
        url = '/api/split_video';

        const tasks = [];
        const fileBlocks = document.querySelectorAll('.split-file-block');
        fileBlocks.forEach(block => {
            const inputPath = block.dataset.path;
            const nameInputs = block.querySelectorAll('.split-part-name');
            const customNames = Array.from(nameInputs).map(inp => inp.value.trim());
            tasks.push({
                input: inputPath,
                custom_names: customNames
            });
        });

        const direction = document.getElementById('split-direction')?.value || 'columns';
        payload = {
            tasks: tasks,
            output_dir: output_dir,
            parts: document.getElementById('split-parts').value,
            direction: direction
        };
    } else if (type === 'crop') {
        if (cropSubMode === 'interactive') {
            await executeInteractiveCrop();
            return;
        } else {
            await executeBatchCrop();
            return;
        }
    }

    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();

        loader.style.display = 'none';
        showMessage(data.message || (data.success ? 'Готово!' : 'Ошибка'), !data.success);
    } catch (err) {
        loader.style.display = 'none';
        showMessage('Произошла ошибка при отправке запроса', true);
    }
}

async function shutdownApp() {
    if (confirm('Вы уверены, что хотите закрыть программу?')) {
        try {
            await fetch('/api/shutdown', { method: 'POST' });
        } catch (e) {}

        document.body.innerHTML = '<div style="display: flex; justify-content: center; align-items: center; height: 100vh; flex-direction: column; gap: 8px;"><h2>Программа успешно закрыта</h2><p style="color: #4B5563;">Вы можете закрыть эту вкладку.</p></div>';

        setTimeout(() => {
            window.close();
        }, 500);
    }
}

// Drag and drop for multi-player synced videos
let draggedItem = null;

function handleDragStart(e) {
    draggedItem = this;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', this.dataset.index);
    setTimeout(() => { this.style.opacity = '0.45'; }, 0);
}
function handleDragOver(e) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; return false; }
function handleDragEnter(e) { e.preventDefault(); this.classList.add('drag-over'); }
function handleDragLeave() { this.classList.remove('drag-over'); }
function handleDrop(e) {
    e.stopPropagation();
    this.classList.remove('drag-over');
    if (draggedItem !== this) {
        const container = document.getElementById('multi-video-container');
        const allItems = [...container.querySelectorAll('.video-wrapper')];
        const draggedIndex = allItems.indexOf(draggedItem);
        const targetIndex = allItems.indexOf(this);

        if (draggedIndex < targetIndex) {
            this.parentNode.insertBefore(draggedItem, this.nextSibling);
        } else {
            this.parentNode.insertBefore(draggedItem, this);
        }
    }
    return false;
}
function handleDragEnd() {
    this.style.opacity = '1';
    document.querySelectorAll('.video-wrapper').forEach(item => item.classList.remove('drag-over'));
}

function updateMultiLayout() {
    const layout = document.getElementById('multi-layout') ? document.getElementById('multi-layout').value : 'grid';
    const container = document.getElementById('multi-video-container');
    if (!container) return;

    container.classList.toggle('layout-row', layout === 'row');
    container.classList.toggle('layout-grid', layout !== 'row');
}

// --- ИНТЕГРАЦИЯ БУФЕРА ОБМЕНА (Ctrl+V) ---
window.addEventListener('paste', async (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;

    const items = (e.clipboardData || e.originalEvent.clipboardData).items;
    for (let item of items) {
        if (item.type.indexOf('image') === 0) {
            const blob = item.getAsFile();
            if (blob) {
                await processPastedBlob(blob);
                break;
            }
        }
    }
});

async function processPastedBlob(blob) {
    const reader = new FileReader();
    reader.onload = async (event) => {
        const base64Data = event.target.result;
        try {
            const res = await fetch('/api/upload_clipboard', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ image_data: base64Data })
            });
            const data = await res.json();
            if (data.success && data.path) {
                if (!globalFiles.includes(data.path)) {
                    globalFiles.push(data.path);
                }
                renderGlobalFiles();
                setTimeout(() => {
                    const items = document.querySelectorAll('.global-file-item');
                    items.forEach(el => {
                        if (el.dataset.path === data.path) {
                            el.classList.add('selected');
                        }
                    });
                    refreshDependentViews();
                }, 50);
                showMessage('Картинка успешно вставлена из буфера обмена!');
            } else {
                showMessage(data.message || 'Не удалось вставить из буфера', true);
            }
        } catch (err) {
            showMessage('Ошибка при вставке изображения из буфера', true);
        }
    };
    reader.readAsDataURL(blob);
}

async function pasteFromClipboard() {
    try {
        if (navigator.clipboard && navigator.clipboard.read) {
            const items = await navigator.clipboard.read();
            for (let item of items) {
                for (let type of item.types) {
                    if (type.startsWith('image/')) {
                        const blob = await item.getType(type);
                        await processPastedBlob(blob);
                        return;
                    }
                }
            }
            showMessage('В буфере обмена не найдено изображение', true);
        } else {
            showMessage('Нажмите Ctrl + V на клавиатуре для вставки из буфера', false);
        }
    } catch (e) {
        showMessage('Нажмите Ctrl + V на клавиатуре для вставки из буфера', false);
    }
}

// --- УПРАВЛЕНИЕ КАЧЕСТВОМ И СЖАТИЕМ ВИДЕО ---
window.updateQualityDescription = function(val) {
    const p = parseInt(val, 10);
    const percentEl = document.getElementById('quality-percent-val');
    const badgeEl = document.getElementById('quality-mode-badge');
    const descEl = document.getElementById('quality-desc-text');

    if (percentEl) percentEl.innerText = p + '%';

    if (badgeEl) {
        badgeEl.classList.remove('pill-active', 'pill-info', 'pill-warning', 'pill-error');
    }

    if (p >= 95) {
        if (badgeEl) {
            badgeEl.innerText = 'Максимальное качество';
            badgeEl.classList.add('pill-info');
        }
        if (descEl) descEl.innerHTML = '<b>100% Качество исходника.</b> Изображение и звук без видимых потерь (размер файла ~100%).';
    } else if (p >= 80) {
        if (badgeEl) {
            badgeEl.innerText = 'Высокое качество (Рекомендуется)';
            badgeEl.classList.add('pill-active');
        }
        if (descEl) descEl.innerHTML = '<b>Высокое качество.</b> Сжимает исходный файл на <b>~20–30%</b> без потери чёткости на экранах.';
    } else if (p >= 65) {
        if (badgeEl) {
            badgeEl.innerText = 'Сбалансированное сжатие';
            badgeEl.classList.add('pill-warning');
        }
        if (descEl) descEl.innerHTML = '<b>Сбалансированный режим.</b> Уменьшает размер файла на <b>~40–50%</b> при хорошем качестве.';
    } else if (p >= 45) {
        if (badgeEl) {
            badgeEl.innerText = 'Сильное сжатие';
            badgeEl.classList.add('pill-warning');
        }
        if (descEl) descEl.innerHTML = '<b>Сильное сжатие.</b> Уменьшает исходный размер видеофайла на <b>~65–75%</b> для отправки по сети.';
    } else {
        if (badgeEl) {
            badgeEl.innerText = 'Максимальная экономия места';
            badgeEl.classList.add('pill-error');
        }
        if (descEl) descEl.innerHTML = '<b>Максимальная экономия.</b> Минимальный размер файла (сжатие размера на <b>80–90%</b>).';
    }

    document.querySelectorAll('.quality-preset-btn').forEach(btn => {
        const btnVal = parseInt(btn.dataset.val, 10);
        let isActive = false;
        if (p >= 95 && btnVal === 100) isActive = true;
        else if (p >= 80 && p < 95 && btnVal === 85) isActive = true;
        else if (p >= 65 && p < 80 && btnVal === 70) isActive = true;
        else if (p < 65 && btnVal === 50) isActive = true;

        btn.classList.toggle('active', isActive);
    });
};

window.setQualityPreset = function(val) {
    const range = document.getElementById('conv-quality');
    if (range) {
        range.value = val;
        window.updateQualityDescription(val);
    }
};

document.addEventListener('DOMContentLoaded', () => {
    fetchStorageInfo();
    const qRange = document.getElementById('conv-quality');
    if (qRange) {
        window.updateQualityDescription(qRange.value);
    }
});

// ==========================================
// Умная нарезка изображений (Crop Editor)
// ==========================================

let cropCurrentFilePath = null;
let cropHLines = [];
let cropVLines = [];
let cropActiveLineType = 'horizontal';
let cropSubMode = 'interactive';
let cropImgNaturalW = 0;
let cropImgNaturalH = 0;
let cropActiveDragType = null;
let cropActiveDragIndex = -1;
let cropLastSavedDir = null;
let cropGuideLine = null;
let cropIsDragging = false;
let cropIsVideo = false;

function isVideoFile(path) {
    return /\.(mp4|mov|avi|mkv|webm|flv|m4v)$/i.test(path);
}

function switchCropSubMode(mode) {
    cropSubMode = mode;
    const interBtn = document.getElementById('crop-mode-interactive-btn');
    const batchBtn = document.getElementById('crop-mode-batch-btn');
    const interView = document.getElementById('crop-interactive-view');
    const batchView = document.getElementById('crop-batch-view');

    if (!interBtn || !batchBtn || !interView || !batchView) return;

    if (mode === 'interactive') {
        interBtn.classList.add('active');
        batchBtn.classList.remove('active');
        interView.style.display = 'block';
        batchView.style.display = 'none';
        updateCropEditor();
    } else {
        batchBtn.classList.add('active');
        interBtn.classList.remove('active');
        interView.style.display = 'none';
        batchView.style.display = 'flex';
    }
}

function updateBatchCropUI() {
    const mode = document.getElementById('batch-crop-mode').value;
    const partsGrp = document.getElementById('batch-parts-group');
    const gridGrp = document.getElementById('batch-grid-group');
    if (!partsGrp || !gridGrp) return;
    if (mode === 'grid') {
        partsGrp.style.display = 'none';
        gridGrp.style.display = 'flex';
    } else {
        partsGrp.style.display = 'flex';
        gridGrp.style.display = 'none';
    }
}

function setCropActiveLineType(type) {
    cropActiveLineType = type;
    const horizBtn = document.getElementById('crop-tool-horiz');
    const vertBtn = document.getElementById('crop-tool-vert');
    if (horizBtn) horizBtn.classList.toggle('active', type === 'horizontal');
    if (vertBtn) vertBtn.classList.toggle('active', type === 'vertical');
    if (cropGuideLine) {
        cropGuideLine.className = 'crop-guide-line ' + type;
    }
}

function clearCropLines() {
    cropHLines = [];
    cropVLines = [];
    renderCropOverlay();
    showMessage('Все линии разреза очищены');
}

function setCropPresetParts(numParts) {
    if (!numParts || numParts < 2) return;
    if (cropActiveLineType === 'horizontal') {
        if (!cropImgNaturalH) return;
        cropHLines = [];
        for (let i = 1; i < numParts; i++) {
            cropHLines.push(Math.round((i * cropImgNaturalH) / numParts));
        }
    } else {
        if (!cropImgNaturalW) return;
        cropVLines = [];
        for (let i = 1; i < numParts; i++) {
            cropVLines.push(Math.round((i * cropImgNaturalW) / numParts));
        }
    }
    renderCropOverlay();
}

function setCropPresetGrid(cols, rows) {
    if (!cropImgNaturalW || !cropImgNaturalH) return;
    cropVLines = [];
    for (let c = 1; c < cols; c++) {
        cropVLines.push(Math.round((c * cropImgNaturalW) / cols));
    }
    cropHLines = [];
    for (let r = 1; r < rows; r++) {
        cropHLines.push(Math.round((r * cropImgNaturalH) / rows));
    }
    renderCropOverlay();
    showMessage(`Установлена сетка ${cols} × ${rows} (${cols * rows} частей)`);
}

function promptCropParts() {
    const dirText = (cropActiveLineType === 'horizontal') ? 'по горизонтали (Y)' : 'по вертикали (X)';
    const val = prompt(`На сколько равных частей разделить ${dirText}?`, '4');
    if (val) {
        const n = parseInt(val, 10);
        if (!isNaN(n) && n >= 2 && n <= 50) {
            setCropPresetParts(n);
        } else {
            alert('Пожалуйста, введите число от 2 до 50');
        }
    }
}

function applyPixelInput(dim) {
    const inputId = (dim === 'y') ? 'crop-pixel-input-y' : 'crop-pixel-input-x';
    const input = document.getElementById(inputId);
    if (!input) return;
    const val = input.value.trim();
    const maxDim = (dim === 'y') ? cropImgNaturalH : cropImgNaturalW;
    if (!maxDim) return;

    if (!val) {
        if (dim === 'y') cropHLines = [];
        else cropVLines = [];
        renderCropOverlay();
        showMessage(dim === 'y' ? 'Горизонтальные линии Y очищены' : 'Вертикальные линии X очищены');
        return;
    }

    const rawTokens = val.split(/[\s,;]+/).filter(Boolean);
    const nums = [];
    for (let t of rawTokens) {
        let n = parseInt(t, 10);
        if (!isNaN(n) && n > 0 && n < maxDim) {
            nums.push(n);
        }
    }

    const sorted = Array.from(new Set(nums)).sort((a, b) => a - b);
    if (dim === 'y') cropHLines = sorted;
    else cropVLines = sorted;

    renderCropOverlay();
    showMessage(`Применены ${dim === 'y' ? 'горизонтальные (Y)' : 'вертикальные (X)'} линии: ${sorted.join(', ')} px`);
}

function promptSingleLinePixel(type, idx) {
    const isH = (type === 'h');
    const maxDim = isH ? cropImgNaturalH : cropImgNaturalW;
    const curr = isH ? cropHLines[idx] : cropVLines[idx];
    const dimWord = isH ? 'горизонтальной линии Y' : 'вертикальной линии X';
    const val = prompt(`Введите точную координату px для ${dimWord} #${idx + 1} (от 1 до ${maxDim - 1}):`, curr);
    if (val === null) return;
    const n = parseInt(val, 10);
    if (!isNaN(n) && n > 0 && n < maxDim) {
        if (isH) {
            cropHLines[idx] = n;
            cropHLines.sort((a, b) => a - b);
        } else {
            cropVLines[idx] = n;
            cropVLines.sort((a, b) => a - b);
        }
        renderCropOverlay();
        showMessage(`Линия установлена на ${n} px`);
    } else {
        alert(`Пожалуйста, введите число от 1 до ${maxDim - 1}`);
    }
}

async function detectImageDividersAuto() {
    if (!cropCurrentFilePath) {
        showMessage('Файл не выбран', true);
        return;
    }

    const loader = document.getElementById('loader');
    loader.style.display = 'flex';

    const videoEl = document.getElementById('crop-video');
    const timeSec = (cropIsVideo && videoEl && !isNaN(videoEl.currentTime)) ? videoEl.currentTime : 0.5;

    try {
        const res = await fetch('/api/detect_image_dividers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                image_path: cropCurrentFilePath,
                direction: 'both',
                time_sec: timeSec
            })
        });
        const data = await res.json();
        loader.style.display = 'none';

        const hFound = data.h_lines || [];
        const vFound = data.v_lines || [];

        if (data.success && (hFound.length > 0 || vFound.length > 0)) {
            cropHLines = hFound;
            cropVLines = vFound;
            renderCropOverlay();
            const totalParts = (cropHLines.length + 1) * (cropVLines.length + 1);
            showMessage(`Найдено разделителей: ${cropHLines.length} гориз., ${cropVLines.length} верт. (всего ${totalParts} частей)`);
        } else {
            showMessage('Чётких одноцветных разделителей не обнаружено. Можете расставить линии кликом или пресетами.');
        }
    } catch (err) {
        loader.style.display = 'none';
        showMessage('Ошибка при поиске разделителей: ' + err.message, true);
    }
}

function updateCropSaveBtnText() {
    const saveBtn = document.getElementById('crop-save-btn');
    const summaryBadge = document.getElementById('crop-summary-badge');
    if (!saveBtn) return;

    const hParts = cropHLines.length + 1;
    const vParts = cropVLines.length + 1;
    const totalParts = hParts * vParts;

    const selectedFiles = getSelectedFiles();
    const mediaFiles = selectedFiles.filter(p => /\.(jpg|jpeg|png|webp|bmp|mp4|mov|avi|mkv|webm|flv|m4v)$/i.test(p));
    const batchChecked = document.getElementById('crop-batch-apply-all')?.checked;

    let summaryText = '1 часть (целиком)';
    if (totalParts > 1) {
        if (cropHLines.length > 0 && cropVLines.length === 0) {
            summaryText = `${hParts} ${getPluralParts(hParts)} (по горизонтали)`;
        } else if (cropVLines.length > 0 && cropHLines.length === 0) {
            summaryText = `${vParts} ${getPluralParts(vParts)} (по вертикали)`;
        } else {
            summaryText = `${totalParts} частей (сетка ${vParts}×${hParts})`;
        }
    }
    if (summaryBadge) summaryBadge.innerText = summaryText;

    if (batchChecked && mediaFiles.length > 1) {
        if (totalParts === 1) {
            saveBtn.innerText = `Сохранить все выбранные файлы (${mediaFiles.length} шт.) целиком`;
        } else {
            saveBtn.innerText = `Разрезать все выбранные файлы (${mediaFiles.length} шт.) на ${totalParts} ${getPluralParts(totalParts)} и сохранить`;
        }
    } else {
        const typeWord = cropIsVideo ? 'видео' : 'фото';
        if (totalParts === 1) {
            saveBtn.innerText = `Сохранить ${typeWord} целиком`;
        } else {
            saveBtn.innerText = `Разрезать ${typeWord} на ${totalParts} ${getPluralParts(totalParts)} и сохранить`;
        }
    }
}

function onCropFileSelectChange(newPath) {
    if (!newPath) return;
    loadCropMediaFile(newPath, false);
}

function loadCropMediaFile(filePath, resetLines = true) {
    cropCurrentFilePath = filePath;
    cropIsVideo = isVideoFile(filePath);

    const nameEl = document.getElementById('crop-filename');
    if (nameEl) nameEl.innerText = filePath.split('\\').pop().split('/').pop();

    const fileSelect = document.getElementById('crop-file-select');
    if (fileSelect && fileSelect.value !== filePath) {
        fileSelect.value = filePath;
    }

    const imgEl = document.getElementById('crop-img');
    const videoEl = document.getElementById('crop-video');
    const formatContainer = document.getElementById('crop-format-container');
    if (formatContainer) formatContainer.style.display = cropIsVideo ? 'none' : 'inline-flex';

    const setupDimensionsAndDividers = (w, h) => {
        cropImgNaturalW = w;
        cropImgNaturalH = h;
        const dimEl = document.getElementById('crop-dimensions');
        if (dimEl) dimEl.innerText = `${cropImgNaturalW}×${cropImgNaturalH} px`;

        if (resetLines) {
            cropHLines = [];
            cropVLines = [];
            renderCropOverlay();
        } else {
            renderCropOverlay();
        }
    };

    if (cropIsVideo) {
        if (imgEl) imgEl.style.display = 'none';
        if (videoEl) {
            videoEl.style.display = 'block';
            videoEl.onloadedmetadata = () => {
                setupDimensionsAndDividers(videoEl.videoWidth || 1920, videoEl.videoHeight || 1080);
            };
            videoEl.src = '/media?path=' + encodeURIComponent(filePath);
        }
    } else {
        if (videoEl) {
            videoEl.pause();
            videoEl.style.display = 'none';
        }
        if (imgEl) {
            imgEl.style.display = 'block';
            imgEl.onload = () => {
                setupDimensionsAndDividers(imgEl.naturalWidth || imgEl.width, imgEl.naturalHeight || imgEl.height);
            };
            imgEl.src = '/media?path=' + encodeURIComponent(filePath);
        }
    }

    initCropOverlayEvents();
}

function updateCropEditor() {
    const selectedFiles = getSelectedFiles();
    const mediaFiles = selectedFiles.filter(p => /\.(jpg|jpeg|png|webp|bmp|mp4|mov|avi|mkv|webm|flv|m4v)$/i.test(p));

    const noFileText = document.getElementById('crop-no-file-text');
    const wrapper = document.getElementById('crop-editor-wrapper');
    if (!noFileText || !wrapper) return;

    if (mediaFiles.length === 0) {
        noFileText.style.display = 'block';
        wrapper.style.display = 'none';
        cropCurrentFilePath = null;
        return;
    }

    noFileText.style.display = 'none';
    wrapper.style.display = 'flex';

    const batchLabel = document.getElementById('crop-batch-label');
    const batchCount = document.getElementById('crop-batch-count');
    const fileSelect = document.getElementById('crop-file-select');
    const nameEl = document.getElementById('crop-filename');

    if (mediaFiles.length > 1) {
        if (batchLabel) batchLabel.style.display = 'inline-flex';
        if (batchCount) batchCount.innerText = mediaFiles.length;
        if (fileSelect) {
            fileSelect.style.display = 'inline-block';
            fileSelect.innerHTML = '';
            mediaFiles.forEach((p, idx) => {
                const opt = document.createElement('option');
                opt.value = p;
                const fn = p.split('\\').pop().split('/').pop();
                opt.innerText = `${idx + 1}. ${fn}`;
                if (p === cropCurrentFilePath || (!cropCurrentFilePath && idx === 0)) {
                    opt.selected = true;
                }
                fileSelect.appendChild(opt);
            });
        }
        if (nameEl) nameEl.style.display = 'none';
    } else {
        if (batchLabel) batchLabel.style.display = 'none';
        if (fileSelect) fileSelect.style.display = 'none';
        if (nameEl) nameEl.style.display = 'inline';
    }

    let filePath = cropCurrentFilePath;
    if (!filePath || !mediaFiles.includes(filePath)) {
        filePath = mediaFiles[0];
    }

    const fileName = filePath.split('\\').pop().split('/').pop();
    if (nameEl) nameEl.innerText = fileName;

    if (cropCurrentFilePath === filePath) {
        renderCropOverlay();
        return;
    }

    loadCropMediaFile(filePath, true);
}

function initCropOverlayEvents() {
    const overlay = document.getElementById('crop-overlay');
    if (!overlay || overlay.dataset.inited) return;
    overlay.dataset.inited = 'true';

    cropGuideLine = document.createElement('div');
    cropGuideLine.className = 'crop-guide-line ' + cropActiveLineType;
    overlay.appendChild(cropGuideLine);

    overlay.addEventListener('mouseenter', () => {
        if (!cropIsDragging && cropGuideLine) {
            cropGuideLine.style.display = 'block';
            cropGuideLine.className = 'crop-guide-line ' + cropActiveLineType;
        }
    });

    overlay.addEventListener('mouseleave', () => {
        if (cropGuideLine) cropGuideLine.style.display = 'none';
    });

    overlay.addEventListener('mousemove', (e) => {
        if (cropIsDragging || !cropGuideLine) return;
        const rect = overlay.getBoundingClientRect();
        if (cropActiveLineType === 'horizontal') {
            const relY = e.clientY - rect.top;
            cropGuideLine.style.top = relY + 'px';
            cropGuideLine.style.left = '0';
        } else {
            const relX = e.clientX - rect.left;
            cropGuideLine.style.left = relX + 'px';
            cropGuideLine.style.top = '0';
        }
    });

    overlay.addEventListener('click', (e) => {
        if (cropIsDragging) return;
        if (e.target.closest('.crop-line-handle') || e.target.closest('.crop-line')) return;

        const rect = overlay.getBoundingClientRect();
        if (cropActiveLineType === 'horizontal') {
            const pct = (e.clientY - rect.top) / rect.height;
            const pixelVal = Math.round(pct * cropImgNaturalH);
            if (pixelVal <= 5 || pixelVal >= cropImgNaturalH - 5) return;
            const existsClose = cropHLines.some(l => Math.abs(l - pixelVal) < 8);
            if (!existsClose) {
                cropHLines.push(pixelVal);
                renderCropOverlay();
            }
        } else {
            const pct = (e.clientX - rect.left) / rect.width;
            const pixelVal = Math.round(pct * cropImgNaturalW);
            if (pixelVal <= 5 || pixelVal >= cropImgNaturalW - 5) return;
            const existsClose = cropVLines.some(l => Math.abs(l - pixelVal) < 8);
            if (!existsClose) {
                cropVLines.push(pixelVal);
                renderCropOverlay();
            }
        }
    });
}

function renderCropOverlay() {
    const overlay = document.getElementById('crop-overlay');
    if (!overlay) return;

    overlay.innerHTML = '';

    cropGuideLine = document.createElement('div');
    cropGuideLine.className = 'crop-guide-line ' + cropActiveLineType;
    overlay.appendChild(cropGuideLine);

    cropHLines.sort((a, b) => a - b);
    cropVLines.sort((a, b) => a - b);

    if (!cropImgNaturalW || !cropImgNaturalH) return;

    const yBoundaries = [0, ...cropHLines, cropImgNaturalH];
    const xBoundaries = [0, ...cropVLines, cropImgNaturalW];
    const hParts = yBoundaries.length - 1;
    const vParts = xBoundaries.length - 1;
    const totalParts = hParts * vParts;

    updateCropSaveBtnText();

    const inputY = document.getElementById('crop-pixel-input-y');
    if (inputY && document.activeElement !== inputY) {
        inputY.value = cropHLines.join(', ');
    }
    const inputX = document.getElementById('crop-pixel-input-x');
    if (inputX && document.activeElement !== inputX) {
        inputX.value = cropVLines.join(', ');
    }

    if (totalParts > 1) {
        let partIdx = 1;
        for (let r = 0; r < hParts; r++) {
            const y0 = yBoundaries[r];
            const y1 = yBoundaries[r + 1];
            const hPart = y1 - y0;
            const midYPct = ((y0 + y1) / 2 / cropImgNaturalH) * 100;

            for (let c = 0; c < vParts; c++) {
                const x0 = xBoundaries[c];
                const x1 = xBoundaries[c + 1];
                const wPart = x1 - x0;
                const midXPct = ((x0 + x1) / 2 / cropImgNaturalW) * 100;

                const badge = document.createElement('div');
                badge.className = 'crop-slice-badge';
                badge.innerText = `Часть ${partIdx} (${wPart}×${hPart})`;
                badge.style.left = midXPct + '%';
                badge.style.top = midYPct + '%';
                badge.style.transform = 'translate(-50%, -50%)';
                overlay.appendChild(badge);
                partIdx++;
            }
        }
    }

    cropHLines.forEach((linePos, idx) => {
        const pct = (linePos / cropImgNaturalH) * 100;

        const lineEl = document.createElement('div');
        lineEl.className = 'crop-line horizontal';
        lineEl.style.top = pct + '%';

        const handleEl = document.createElement('div');
        handleEl.className = 'crop-line-handle';
        handleEl.style.top = pct + '%';
        handleEl.style.left = '50%';
        handleEl.title = 'Потяните, чтобы изменить положение линии';

        const coordSpan = document.createElement('span');
        coordSpan.innerText = `Y: ${linePos} px (${pct.toFixed(0)}%)`;
        coordSpan.title = 'Нажмите, чтобы ввести точный пиксель';
        coordSpan.style.cursor = 'pointer';
        coordSpan.addEventListener('click', (e) => {
            e.stopPropagation();
            promptSingleLinePixel('h', idx);
        });

        const delBtn = document.createElement('span');
        delBtn.className = 'crop-line-del';
        delBtn.title = 'Удалить эту линию';
        delBtn.innerText = '✕';
        delBtn.addEventListener('mousedown', (e) => e.stopPropagation());
        delBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            cropHLines.splice(idx, 1);
            renderCropOverlay();
        });

        handleEl.appendChild(coordSpan);
        handleEl.appendChild(delBtn);

        const startDrag = (e) => {
            if (e.target.closest('.crop-line-del')) return;
            e.preventDefault();
            e.stopPropagation();
            cropIsDragging = true;
            cropActiveDragType = 'h';
            cropActiveDragIndex = idx;
            lineEl.classList.add('active');
            if (cropGuideLine) cropGuideLine.style.display = 'none';

            const overlayRect = overlay.getBoundingClientRect();

            const onMouseMove = (moveEvent) => {
                const clientY = moveEvent.clientY;
                const clampedY = Math.max(overlayRect.top + 2, Math.min(overlayRect.bottom - 2, clientY));
                const ratio = (clampedY - overlayRect.top) / overlayRect.height;
                let newPos = Math.round(ratio * cropImgNaturalH);
                newPos = Math.max(5, Math.min(cropImgNaturalH - 5, newPos));

                const newPct = (newPos / cropImgNaturalH) * 100;
                lineEl.style.top = newPct + '%';
                handleEl.style.top = newPct + '%';
                coordSpan.innerText = `Y: ${newPos} px (${newPct.toFixed(0)}%)`;
                cropHLines[idx] = newPos;

                if (inputY && document.activeElement !== inputY) {
                    const sortedPreview = [...cropHLines].sort((a, b) => a - b);
                    inputY.value = sortedPreview.join(', ');
                }
            };

            const onMouseUp = () => {
                window.removeEventListener('mousemove', onMouseMove);
                window.removeEventListener('mouseup', onMouseUp);
                setTimeout(() => { cropIsDragging = false; }, 50);
                renderCropOverlay();
            };

            window.addEventListener('mousemove', onMouseMove);
            window.addEventListener('mouseup', onMouseUp);
        };

        lineEl.addEventListener('mousedown', startDrag);
        handleEl.addEventListener('mousedown', startDrag);

        overlay.appendChild(lineEl);
        overlay.appendChild(handleEl);
    });

    cropVLines.forEach((linePos, idx) => {
        const pct = (linePos / cropImgNaturalW) * 100;

        const lineEl = document.createElement('div');
        lineEl.className = 'crop-line vertical';
        lineEl.style.left = pct + '%';

        const handleEl = document.createElement('div');
        handleEl.className = 'crop-line-handle vertical';
        handleEl.style.left = pct + '%';
        handleEl.style.top = '50%';
        handleEl.title = 'Потяните, чтобы изменить положение линии';

        const coordSpan = document.createElement('span');
        coordSpan.innerText = `X: ${linePos} px (${pct.toFixed(0)}%)`;
        coordSpan.title = 'Нажмите, чтобы ввести точный пиксель';
        coordSpan.style.cursor = 'pointer';
        coordSpan.addEventListener('click', (e) => {
            e.stopPropagation();
            promptSingleLinePixel('v', idx);
        });

        const delBtn = document.createElement('span');
        delBtn.className = 'crop-line-del';
        delBtn.title = 'Удалить эту линию';
        delBtn.innerText = '✕';
        delBtn.addEventListener('mousedown', (e) => e.stopPropagation());
        delBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            cropVLines.splice(idx, 1);
            renderCropOverlay();
        });

        handleEl.appendChild(coordSpan);
        handleEl.appendChild(delBtn);

        const startDrag = (e) => {
            if (e.target.closest('.crop-line-del')) return;
            e.preventDefault();
            e.stopPropagation();
            cropIsDragging = true;
            cropActiveDragType = 'v';
            cropActiveDragIndex = idx;
            lineEl.classList.add('active');
            if (cropGuideLine) cropGuideLine.style.display = 'none';

            const overlayRect = overlay.getBoundingClientRect();

            const onMouseMove = (moveEvent) => {
                const clientX = moveEvent.clientX;
                const clampedX = Math.max(overlayRect.left + 2, Math.min(overlayRect.right - 2, clientX));
                const ratio = (clampedX - overlayRect.left) / overlayRect.width;
                let newPos = Math.round(ratio * cropImgNaturalW);
                newPos = Math.max(5, Math.min(cropImgNaturalW - 5, newPos));

                const newPct = (newPos / cropImgNaturalW) * 100;
                lineEl.style.left = newPct + '%';
                handleEl.style.left = newPct + '%';
                coordSpan.innerText = `X: ${newPos} px (${newPct.toFixed(0)}%)`;
                cropVLines[idx] = newPos;

                if (inputX && document.activeElement !== inputX) {
                    const sortedPreview = [...cropVLines].sort((a, b) => a - b);
                    inputX.value = sortedPreview.join(', ');
                }
            };

            const onMouseUp = () => {
                window.removeEventListener('mousemove', onMouseMove);
                window.removeEventListener('mouseup', onMouseUp);
                setTimeout(() => { cropIsDragging = false; }, 50);
                renderCropOverlay();
            };

            window.addEventListener('mousemove', onMouseMove);
            window.addEventListener('mouseup', onMouseUp);
        };

        lineEl.addEventListener('mousedown', startDrag);
        handleEl.addEventListener('mousedown', startDrag);

        overlay.appendChild(lineEl);
        overlay.appendChild(handleEl);
    });
}

function getPluralParts(n) {
    if (n % 10 === 1 && n % 100 !== 11) return 'часть';
    if (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) return 'части';
    return 'частей';
}

function getPluralLines(n) {
    if (n % 10 === 1 && n % 100 !== 11) return 'линия';
    if (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) return 'линии';
    return 'линий';
}

async function executeInteractiveCrop() {
    const selectedFiles = getSelectedFiles();
    const mediaFiles = selectedFiles.filter(p => /\.(jpg|jpeg|png|webp|bmp|mp4|mov|avi|mkv|webm|flv|m4v)$/i.test(p));

    if (mediaFiles.length === 0 && !cropCurrentFilePath) {
        showMessage('Выберите файл для нарезки', true);
        return;
    }

    const applyToAll = (document.getElementById('crop-batch-apply-all')?.checked && mediaFiles.length > 1);
    const filesToCut = applyToAll ? mediaFiles : (cropCurrentFilePath ? [cropCurrentFilePath] : [mediaFiles[0]]);

    const dirRes = await fetch('/api/browse_output_dir');
    const dirData = await dirRes.json();
    if (!dirData.path) return;

    const output_dir = dirData.path;
    const loader = document.getElementById('loader');
    loader.style.display = 'flex';
    document.getElementById('result-message').style.display = 'none';

    const subfolderMode = document.getElementById('crop-subfolder-mode')?.value || 'single';
    const payload = {
        mode: 'custom_lines',
        inputs: filesToCut,
        h_lines: cropHLines,
        v_lines: cropVLines,
        lines: (cropHLines.length > 0 ? cropHLines : cropVLines),
        direction: (cropHLines.length > 0 ? 'horizontal' : 'vertical'),
        base_width: cropImgNaturalW,
        base_height: cropImgNaturalH,
        base_dimension: (cropHLines.length > 0 ? cropImgNaturalH : cropImgNaturalW),
        output_dir: output_dir,
        subfolder_mode: subfolderMode,
        create_subfolder: (subfolderMode === 'separate'),
        format: document.getElementById('crop-save-format')?.value || 'keep'
    };

    try {
        const res = await fetch('/api/split_images', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        loader.style.display = 'none';

        if (data.success) {
            cropLastSavedDir = data.output_dir || output_dir;
            showMessage(data.message || 'Все части успешно сохранены!');

            const resultsContainer = document.getElementById('crop-results-container');
            const gallery = document.getElementById('crop-results-gallery');
            const countEl = document.getElementById('crop-results-count');

            if (data.saved_files && data.saved_files.length > 0 && resultsContainer && gallery) {
                gallery.innerHTML = '';
                if (countEl) countEl.innerText = data.saved_files.length;

                data.saved_files.forEach(f => {
                    const card = document.createElement('div');
                    card.className = 'crop-result-card';
                    const isVid = f.type === 'video' || f.name.endsWith('.mp4');
                    const mediaHtml = isVid
                        ? `<video class="crop-result-thumb" src="/media?path=${encodeURIComponent(f.path)}" controls preload="metadata"></video>`
                        : `<img class="crop-result-thumb" src="/media?path=${encodeURIComponent(f.path)}" alt="${f.name}">`;

                    card.innerHTML = `
                        ${mediaHtml}
                        <div class="crop-result-name" title="${f.name}">${f.name}</div>
                        <div class="crop-result-dims">${f.width} × ${f.height} px</div>
                    `;
                    gallery.appendChild(card);
                });

                resultsContainer.style.display = 'flex';
                resultsContainer.scrollIntoView({ behavior: 'smooth' });
            }
        } else {
            showMessage(data.message || 'Ошибка при нарезке', true);
        }
    } catch (err) {
        loader.style.display = 'none';
        showMessage('Ошибка сети или сервера: ' + err.message, true);
    }
}

async function executeBatchCrop() {
    const selectedFiles = getSelectedFiles();
    const mediaFiles = selectedFiles.filter(p => /\.(jpg|jpeg|png|webp|bmp|mp4|mov|avi|mkv|webm|flv|m4v)$/i.test(p));

    if (mediaFiles.length === 0) {
        showMessage('Выделите хотя бы один файл (фото или видео) в блоке выше', true);
        return;
    }

    const dirRes = await fetch('/api/browse_output_dir');
    const dirData = await dirRes.json();
    if (!dirData.path) return;

    const output_dir = dirData.path;
    const loader = document.getElementById('loader');
    loader.style.display = 'flex';
    document.getElementById('result-message').style.display = 'none';

    const mode = document.getElementById('batch-crop-mode').value;
    const subfolderMode = document.getElementById('batch-crop-subfolder-mode')?.value || 'single';
    const payload = {
        mode: mode === 'grid' ? 'grid' : 'equal',
        inputs: mediaFiles,
        output_dir: output_dir,
        direction: mode,
        parts: parseInt(document.getElementById('batch-crop-parts').value, 10) || 4,
        grid_cols: parseInt(document.getElementById('batch-grid-cols').value, 10) || 2,
        grid_rows: parseInt(document.getElementById('batch-grid-rows').value, 10) || 2,
        subfolder_mode: subfolderMode,
        create_subfolder: (subfolderMode === 'separate')
    };

    try {
        const res = await fetch('/api/split_images', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        loader.style.display = 'none';

        if (data.success) {
            cropLastSavedDir = data.output_dir || output_dir;
            showMessage(data.message || 'Все файлы успешно разрезаны!');
        } else {
            showMessage(data.message || 'Ошибка при нарезке', true);
        }
    } catch (err) {
        loader.style.display = 'none';
        showMessage('Ошибка: ' + err.message, true);
    }
}

async function openCropOutputFolder() {
    if (!cropLastSavedDir) return;
    try {
        await fetch('/api/open_folder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: cropLastSavedDir })
        });
    } catch (e) {}
}

/* ============================================================
   РАЗДЕЛ: КОНСТРУКТОР РОЛИКОВ (СБОРКА РОЛИКОВ)
   ============================================================ */

let builderSubMode = 'seamless';
let builderQueue = []; // [{ path, name, type, duration }]

function toggleBuilderHelp(e) {
    if (e) e.stopPropagation();
    const pop = document.getElementById('builder-help-popover');
    if (pop) pop.hidden = !pop.hidden;
}

document.addEventListener('click', (e) => {
    const pop = document.getElementById('builder-help-popover');
    const btn = document.getElementById('builder-help-btn');
    if (pop && !pop.hidden && !pop.contains(e.target) && e.target !== btn) {
        pop.hidden = true;
    }
});

function setBuilderSubMode(mode) {
    builderSubMode = mode;
    const seamlessBtn = document.getElementById('builder-submode-seamless-btn');
    const splitBtn = document.getElementById('builder-submode-split-btn');
    const seamlessView = document.getElementById('builder-seamless-view');
    const splitView = document.getElementById('builder-split-view');

    if (mode === 'seamless') {
        seamlessBtn.classList.add('active');
        splitBtn.classList.remove('active');
        seamlessView.style.display = 'flex';
        splitView.style.display = 'none';
    } else {
        splitBtn.classList.add('active');
        seamlessBtn.classList.remove('active');
        seamlessView.style.display = 'none';
        splitView.style.display = 'flex';
    }
    updateBuilderView();
}

function isVideoPath(filePath) {
    if (!filePath) return false;
    const ext = filePath.split('.').pop().toLowerCase();
    return ['mp4', 'mov', 'avi', 'mkv', 'webm', 'flv', 'ts', 'm4v'].includes(ext);
}

function updateBuilderView() {
    const selectedFiles = getSelectedFiles();
    const emptyHint = document.getElementById('builder-empty-hint');
    const queueContainer = document.getElementById('builder-queue-container');

    if (builderSubMode === 'seamless') {
        if (selectedFiles.length === 0) {
            if (emptyHint) emptyHint.style.display = 'block';
            if (queueContainer) queueContainer.style.display = 'none';
            builderQueue = [];
            updateBuilderSummary();
            return;
        }
        if (emptyHint) emptyHint.style.display = 'none';
        if (queueContainer) queueContainer.style.display = 'flex';

        const existingDurations = {};
        builderQueue.forEach(item => {
            existingDurations[item.path] = item.duration;
        });

        const defaultImgDur = parseFloat(document.getElementById('builder-all-img-dur')?.value) || 5.0;

        const newQueue = [];
        selectedFiles.forEach(path => {
            const fileName = path.split('\\').pop().split('/').pop();
            const isVid = isVideoPath(path);
            const cached = mediaInfoCache[path];
            const savedDur = existingDurations[path];
            const dur = savedDur !== undefined
                ? savedDur
                : (isVid ? (cached && cached.duration ? cached.duration : 10.0) : defaultImgDur);

            newQueue.push({
                path: path,
                name: fileName,
                type: isVid ? 'video' : 'image',
                duration: dur
            });
        });

        const currentPaths = builderQueue.map(i => i.path).join('|');
        const newPaths = newQueue.map(i => i.path).join('|');
        if (currentPaths !== newPaths) {
            builderQueue = newQueue;
        } else {
            // Update video durations if metadata arrived
            builderQueue.forEach(item => {
                const cached = mediaInfoCache[item.path];
                if (item.type === 'video' && cached && cached.duration) {
                    item.duration = cached.duration;
                }
            });
        }

        renderBuilderQueue();
        updateBuilderSummary();
    } else if (builderSubMode === 'split') {
        const slot1Select = document.getElementById('split-screen-slot1');
        const slot2Select = document.getElementById('split-screen-slot2');
        if (!slot1Select || !slot2Select) return;

        const availableFiles = selectedFiles.length > 0 ? selectedFiles : globalFiles;
        const currentSlot1 = slot1Select.value;
        const currentSlot2 = slot2Select.value;

        slot1Select.innerHTML = '';
        slot2Select.innerHTML = '';

        if (availableFiles.length === 0) {
            const opt = document.createElement('option');
            opt.value = '';
            opt.innerText = 'Нет файлов (добавьте файлы выше)';
            slot1Select.appendChild(opt);
            slot2Select.appendChild(opt.cloneNode(true));
        } else {
            availableFiles.forEach(path => {
                const fileName = path.split('\\').pop().split('/').pop();
                const isVid = isVideoPath(path);
                const prefix = isVid ? '[Видео] ' : '[Фото] ';

                const opt1 = document.createElement('option');
                opt1.value = path;
                opt1.innerText = prefix + fileName;
                slot1Select.appendChild(opt1);

                const opt2 = document.createElement('option');
                opt2.value = path;
                opt2.innerText = prefix + fileName;
                slot2Select.appendChild(opt2);
            });

            if (currentSlot1 && availableFiles.includes(currentSlot1)) {
                slot1Select.value = currentSlot1;
            } else {
                const firstVideo = availableFiles.find(p => isVideoPath(p));
                slot1Select.value = firstVideo || availableFiles[0];
            }

            if (currentSlot2 && availableFiles.includes(currentSlot2)) {
                slot2Select.value = currentSlot2;
            } else {
                const firstImg = availableFiles.find(p => !isVideoPath(p) && p !== slot1Select.value);
                if (firstImg) {
                    slot2Select.value = firstImg;
                } else if (availableFiles.length > 1) {
                    slot2Select.value = availableFiles[1];
                } else {
                    slot2Select.value = availableFiles[0];
                }
            }
        }

        updateSplitScreenPreview();
    }
}

function renderBuilderQueue() {
    const listContainer = document.getElementById('builder-queue-list');
    const countBadge = document.getElementById('builder-queue-count');
    if (countBadge) {
        countBadge.textContent = `${builderQueue.length} ${getPluralItems(builderQueue.length)}`;
    }
    if (!listContainer) return;
    listContainer.innerHTML = '';

    builderQueue.forEach((item, index) => {
        const row = document.createElement('div');
        row.className = 'queue-item';
        const cached = mediaInfoCache[item.path];
        const dimsText = (cached && cached.width && cached.height) ? `${cached.width}×${cached.height}` : 'Авто';
        const subText = item.type === 'video'
            ? `${dimsText}${cached && cached.fps ? ` • ${cached.fps} fps` : ''}`
            : `${dimsText} • Статика`;

        const leftBox = document.createElement('div');
        leftBox.className = 'queue-item-left';

        const numBadge = document.createElement('span');
        numBadge.className = 'queue-index-badge';
        numBadge.innerText = String(index + 1);

        const iconBox = document.createElement('div');
        iconBox.className = `queue-icon-box ${item.type}`;
        iconBox.innerHTML = item.type === 'video'
            ? `<svg class="icon-svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"></rect><polygon points="10 9 15 12 10 15 10 9" fill="currentColor" stroke="none"></polygon></svg>`
            : `<svg class="icon-svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>`;

        const metaBox = document.createElement('div');
        metaBox.className = 'queue-item-meta';

        const nameDiv = document.createElement('div');
        nameDiv.className = 'queue-item-name';
        nameDiv.innerText = item.name;
        nameDiv.title = item.name;

        const subDiv = document.createElement('div');
        subDiv.className = 'queue-item-sub';
        subDiv.innerText = subText;

        metaBox.appendChild(nameDiv);
        metaBox.appendChild(subDiv);

        leftBox.appendChild(numBadge);
        leftBox.appendChild(iconBox);
        leftBox.appendChild(metaBox);

        const rightBox = document.createElement('div');
        rightBox.className = 'queue-item-right';

        const typePill = document.createElement('span');
        typePill.className = `pill ${item.type === 'video' ? 'pill-active' : 'pill-info'}`;
        typePill.innerText = item.type === 'video' ? 'Видео' : 'Фото';
        rightBox.appendChild(typePill);

        if (item.type === 'image') {
            const durInput = document.createElement('input');
            durInput.type = 'number';
            durInput.min = '1';
            durInput.max = '300';
            durInput.value = item.duration;
            durInput.className = 'input queue-dur-input';
            durInput.onchange = (e) => {
                const val = parseFloat(e.target.value) || 5.0;
                item.duration = Math.max(1, Math.min(300, val));
                updateBuilderSummary();
            };

            const secLabel = document.createElement('span');
            secLabel.style.color = 'var(--on-surface-variant)';
            secLabel.innerText = 'сек';

            rightBox.appendChild(durInput);
            rightBox.appendChild(secLabel);
        } else {
            const durChip = document.createElement('span');
            durChip.className = 'queue-dur-chip';
            durChip.innerText = `${Math.round(item.duration)} сек`;
            rightBox.appendChild(durChip);
        }

        const moveUpBtn = document.createElement('button');
        moveUpBtn.type = 'button';
        moveUpBtn.className = 'btn-icon-box';
        moveUpBtn.title = 'Переместить выше';
        moveUpBtn.setAttribute('aria-label', 'Вверх');
        moveUpBtn.disabled = (index === 0);
        moveUpBtn.innerHTML = '<svg class="icon-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"></line><polyline points="5 12 12 5 19 12"></polyline></svg>';
        moveUpBtn.onclick = () => moveBuilderItem(index, -1);

        const moveDownBtn = document.createElement('button');
        moveDownBtn.type = 'button';
        moveDownBtn.className = 'btn-icon-box';
        moveDownBtn.title = 'Переместить ниже';
        moveDownBtn.setAttribute('aria-label', 'Вниз');
        moveDownBtn.disabled = (index === builderQueue.length - 1);
        moveDownBtn.innerHTML = '<svg class="icon-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><polyline points="19 12 12 19 5 12"></polyline></svg>';
        moveDownBtn.onclick = () => moveBuilderItem(index, 1);

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn-icon-box danger';
        removeBtn.title = 'Убрать из очереди';
        removeBtn.setAttribute('aria-label', 'Удалить');
        removeBtn.innerHTML = '<svg class="icon-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
        removeBtn.onclick = () => removeBuilderItem(index);

        rightBox.appendChild(moveUpBtn);
        rightBox.appendChild(moveDownBtn);
        rightBox.appendChild(removeBtn);

        row.appendChild(leftBox);
        row.appendChild(rightBox);
        listContainer.appendChild(row);
    });
}

function moveBuilderItem(index, delta) {
    const newIdx = index + delta;
    if (newIdx < 0 || newIdx >= builderQueue.length) return;
    const temp = builderQueue[index];
    builderQueue[index] = builderQueue[newIdx];
    builderQueue[newIdx] = temp;
    renderBuilderQueue();
    updateBuilderSummary();
}

function removeBuilderItem(index) {
    const removed = builderQueue.splice(index, 1)[0];
    if (removed) {
        document.querySelectorAll('.global-file-item').forEach(el => {
            if (el.dataset.path === removed.path) {
                el.classList.remove('selected');
            }
        });
    }
    updateBuilderView();
}

function applyAllImageDurations(val) {
    const num = parseFloat(val) || 5.0;
    builderQueue.forEach(item => {
        if (item.type === 'image') {
            item.duration = Math.max(1, Math.min(300, num));
        }
    });
    renderBuilderQueue();
    updateBuilderSummary();
}

function updateBuilderSummary() {
    const summaryEl = document.getElementById('builder-calc-summary');
    if (!summaryEl) return;

    if (builderQueue.length === 0) {
        summaryEl.innerText = 'Итоговая длительность: ~0 сек';
        return;
    }

    const loopCount = parseInt(document.getElementById('builder-loop-count')?.value, 10) || 1;
    let cycleDur = 0;
    builderQueue.forEach(item => {
        cycleDur += (item.duration || 5.0);
    });

    const totalDur = Math.round(cycleDur * loopCount);
    let durText = `${totalDur} сек`;
    if (totalDur >= 60) {
        const mins = Math.floor(totalDur / 60);
        const secs = totalDur % 60;
        durText = `${mins} мин ${secs > 0 ? secs + ' сек' : ''} (${totalDur} с)`;
    }

    summaryEl.innerText = `Итоговая длительность: ~${durText} (${loopCount}×)`;
}

function updateSplitDurationUI() {
    const mode = document.getElementById('split-screen-duration-mode')?.value;
    const customGroup = document.getElementById('split-screen-custom-sec-group');
    if (customGroup) {
        customGroup.style.display = (mode === 'custom') ? 'flex' : 'none';
    }
}

function updateSplitScreenPreview() {
    const canvasSelect = document.getElementById('split-screen-canvas')?.value || '1920:1080';
    const customDimBox = document.getElementById('split-screen-custom-dim');
    let canvasW = 1920;
    let canvasH = 1080;

    if (canvasSelect === 'custom') {
        if (customDimBox) customDimBox.style.display = 'flex';
        canvasW = parseInt(document.getElementById('split-screen-custom-w')?.value, 10) || 1920;
        canvasH = parseInt(document.getElementById('split-screen-custom-h')?.value, 10) || 1080;
    } else {
        if (customDimBox) customDimBox.style.display = 'none';
        const parts = canvasSelect.split(':');
        canvasW = parseInt(parts[0], 10) || 1920;
        canvasH = parseInt(parts[1], 10) || 1080;
    }

    const dimLabel = document.getElementById('split-screen-preview-dim-label');
    if (dimLabel) dimLabel.innerText = `${canvasW} × ${canvasH} px`;

    const previewBox = document.getElementById('split-screen-preview-box');
    const zone1 = document.getElementById('split-preview-zone1');
    const zone2 = document.getElementById('split-preview-zone2');
    const zone1Label = document.getElementById('split-preview-zone1-label');
    const zone2Label = document.getElementById('split-preview-zone2-label');

    if (!previewBox || !zone1 || !zone2) return;

    previewBox.style.aspectRatio = `${canvasW} / ${canvasH}`;

    const layout = document.getElementById('split-screen-layout')?.value || 'horizontal_50_50';
    const isVertLayout = layout.startsWith('vertical');

    if (isVertLayout) {
        previewBox.style.flexDirection = layout === 'vertical_swap' ? 'column-reverse' : 'column';
        zone1.style.width = '100%';
        zone2.style.width = '100%';
        zone1.style.height = 'auto';
        zone2.style.height = 'auto';

        if (layout.includes('60_40')) {
            zone1.style.flex = '6';
            zone2.style.flex = '4';
        } else if (layout.includes('40_60')) {
            zone1.style.flex = '4';
            zone2.style.flex = '6';
        } else {
            zone1.style.flex = '1';
            zone2.style.flex = '1';
        }
    } else {
        previewBox.style.flexDirection = layout === 'horizontal_swap' ? 'row-reverse' : 'row';
        zone1.style.height = '100%';
        zone2.style.height = '100%';
        zone1.style.width = 'auto';
        zone2.style.width = 'auto';

        if (layout.includes('60_40')) {
            zone1.style.flex = '6';
            zone2.style.flex = '4';
        } else if (layout.includes('40_60')) {
            zone1.style.flex = '4';
            zone2.style.flex = '6';
        } else {
            zone1.style.flex = '1';
            zone2.style.flex = '1';
        }
    }

    const slot1Path = document.getElementById('split-screen-slot1')?.value;
    const slot2Path = document.getElementById('split-screen-slot2')?.value;
    if (zone1Label) {
        zone1Label.innerText = slot1Path ? slot1Path.split('\\').pop().split('/').pop() : '-';
    }
    if (zone2Label) {
        zone2Label.innerText = slot2Path ? slot2Path.split('\\').pop().split('/').pop() : '-';
    }
}

async function buildSeamlessConcat() {
    if (builderQueue.length === 0) {
        showMessage('В очереди нет файлов. Выберите медиафайлы в блоке выше.', true);
        return;
    }

    const dirRes = await fetch('/api/browse_output_dir');
    const dirData = await dirRes.json();
    if (!dirData.path) return;
    const output_dir = dirData.path;

    const loader = document.getElementById('loader');
    loader.style.display = 'flex';
    document.getElementById('result-message').style.display = 'none';

    const canvasResVal = document.getElementById('builder-canvas-res')?.value || 'auto';
    let targetW = 0, targetH = 0;
    if (canvasResVal !== 'auto') {
        const parts = canvasResVal.split(':');
        targetW = parseInt(parts[0], 10) || 1920;
        targetH = parseInt(parts[1], 10) || 1080;
    }

    const payload = {
        items: builderQueue,
        loop_count: parseInt(document.getElementById('builder-loop-count')?.value, 10) || 1,
        target_w: targetW,
        target_h: targetH,
        fps: parseInt(document.getElementById('builder-fps')?.value, 10) || 30,
        remove_audio: document.getElementById('builder-remove-audio')?.checked ?? true,
        fit_mode: 'cover',
        output_dir: output_dir
    };

    try {
        const res = await fetch('/api/build_seamless_concat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        loader.style.display = 'none';

        if (data.success) {
            cropLastSavedDir = output_dir;
            showMessage(`${data.message || 'Ролик успешно собран без вспышек!'}<div style="margin-top: 8px;"><button type="button" class="btn btn-secondary btn-sm" onclick="openCropOutputFolder()">Открыть папку с роликом</button></div>`, false, true);
        } else {
            showMessage(`Ошибка: ${data.message || 'Не удалось создать ролик'}`, true);
        }
    } catch (err) {
        loader.style.display = 'none';
        showMessage('Ошибка при склейке: ' + err.message, true);
    }
}

async function buildSplitScreen() {
    const slot1Path = document.getElementById('split-screen-slot1')?.value;
    const slot2Path = document.getElementById('split-screen-slot2')?.value;

    if (!slot1Path || !slot2Path) {
        showMessage('Выберите медиафайлы для Зоны 1 и Зоны 2', true);
        return;
    }

    const dirRes = await fetch('/api/browse_output_dir');
    const dirData = await dirRes.json();
    if (!dirData.path) return;
    const output_dir = dirData.path;

    const loader = document.getElementById('loader');
    loader.style.display = 'flex';
    document.getElementById('result-message').style.display = 'none';

    const canvasSelect = document.getElementById('split-screen-canvas')?.value || '1920:1080';
    let canvasW = 1920, canvasH = 1080;
    if (canvasSelect === 'custom') {
        canvasW = parseInt(document.getElementById('split-screen-custom-w')?.value, 10) || 1920;
        canvasH = parseInt(document.getElementById('split-screen-custom-h')?.value, 10) || 1080;
    } else {
        const parts = canvasSelect.split(':');
        canvasW = parseInt(parts[0], 10) || 1920;
        canvasH = parseInt(parts[1], 10) || 1080;
    }

    const durMode = document.getElementById('split-screen-duration-mode')?.value || 'video_dur';
    const customSec = parseFloat(document.getElementById('split-screen-custom-sec')?.value) || 10.0;

    const payload = {
        slot1: { path: slot1Path, type: isVideoPath(slot1Path) ? 'video' : 'image' },
        slot2: { path: slot2Path, type: isVideoPath(slot2Path) ? 'video' : 'image' },
        canvas_w: canvasW,
        canvas_h: canvasH,
        layout: document.getElementById('split-screen-layout')?.value || 'horizontal_50_50',
        fit_mode: document.getElementById('split-screen-fit')?.value || 'cover',
        duration_mode: durMode,
        custom_duration: customSec,
        fps: 30,
        output_dir: output_dir
    };

    try {
        const res = await fetch('/api/build_split_screen', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        loader.style.display = 'none';

        if (data.success) {
            cropLastSavedDir = output_dir;
            showMessage(`${data.message || 'Сплит-ролик успешно собран!'}<div style="margin-top: 8px;"><button type="button" class="btn btn-secondary btn-sm" onclick="openCropOutputFolder()">Открыть папку с роликом</button></div>`, false, true);
        } else {
            showMessage(`Ошибка: ${data.message || 'Не удалось создать сплит-ролик'}`, true);
        }
    } catch (err) {
        loader.style.display = 'none';
        showMessage('Ошибка при создании сплит-ролика: ' + err.message, true);
    }
}

let peerAdbFound = false;
async function syncPeerAdbLink() {
    const link = document.getElementById('nav-adb-panel-link');
    if (!link) return;
    try {
        const res = await fetch('/api/peer_url');
        if (!res.ok) return;
        const data = await res.json();
        if (data && data.url) {
            link.href = data.url;
            peerAdbFound = Boolean(data.found);
        }
    } catch (e) {}
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => syncPeerAdbLink());
} else {
    syncPeerAdbLink();
}
const _adbNavEl = document.getElementById('nav-adb-panel-link');
if (_adbNavEl) {
    _adbNavEl.addEventListener('mouseenter', () => {
        if (!peerAdbFound) syncPeerAdbLink();
    });
}
