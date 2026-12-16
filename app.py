import os
import sys

if sys.stdout is None:
    sys.stdout = open(os.devnull, "w", encoding="utf-8")
if sys.stderr is None:
    sys.stderr = open(os.devnull, "w", encoding="utf-8")
import subprocess
import socket
import threading
import urllib.request
import webbrowser
from flask import Flask, render_template, request, jsonify, send_file, make_response
import tkinter as tk
from tkinter import filedialog

# PyInstaller compatibility for static and template folders
if getattr(sys, 'frozen', False):
    template_folder = os.path.join(sys._MEIPASS, 'templates')
    static_folder = os.path.join(sys._MEIPASS, 'static')
    FFMPEG_EXE = os.path.join(sys._MEIPASS, 'ffmpeg.exe')
else:
    template_folder = 'templates'
    static_folder = 'static'
    import imageio_ffmpeg
    FFMPEG_EXE = imageio_ffmpeg.get_ffmpeg_exe()

app = Flask(__name__, static_folder=static_folder, template_folder=template_folder)
app.config['TEMPLATES_AUTO_RELOAD'] = True

ACTIVE_PORT = 5000
_NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

from concurrent.futures import ThreadPoolExecutor
_tk_executor = ThreadPoolExecutor(max_workers=1)

def _exec_tk_dialog_cli(json_in_path, json_out_path):
    """Run a file/folder dialog in a child process and write JSON result."""
    import json
    with open(json_in_path, "r", encoding="utf-8") as f:
        cfg = json.load(f)

    mode = cfg.get("mode", "single")
    title = cfg.get("title", "")
    filetypes = [tuple(x) for x in (cfg.get("filetypes") or [("All files", "*.*")])]
    defaultext = cfg.get("defaultext", "")

    root = tk.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    root.lift()
    root.focus_force()

    try:
        if mode == "multiple":
            res = list(filedialog.askopenfilenames(parent=root, title=title, filetypes=filetypes))
        elif mode == "single":
            res = filedialog.askopenfilename(parent=root, title=title, filetypes=filetypes)
        elif mode == "dir":
            res = filedialog.askdirectory(parent=root, title=title)
        elif mode == "save":
            res = filedialog.asksaveasfilename(parent=root, title=title, defaultextension=defaultext, filetypes=filetypes)
        else:
            res = None
        with open(json_out_path, "w", encoding="utf-8") as f:
            json.dump(res, f)
    except Exception:
        with open(json_out_path, "w", encoding="utf-8") as f:
            json.dump(None, f)
    finally:
        try:
            root.destroy()
        except Exception:
            pass

def run_dialog_subprocess(mode, title, filetypes=None, defaultextension=""):
    import json
    import tempfile
    import time
    
    stamp = int(time.time() * 1000)
    tmp_out = os.path.join(tempfile.gettempdir(), f"dlg_{mode}_{stamp}.json")
    
    if getattr(sys, 'frozen', False):
        tmp_in = os.path.join(tempfile.gettempdir(), f"dlg_in_{mode}_{stamp}.json")
        try:
            with open(tmp_in, "w", encoding="utf-8") as f:
                json.dump({
                    "mode": mode,
                    "title": title,
                    "filetypes": filetypes or [("All files", "*.*")],
                    "defaultext": defaultextension,
                }, f)
            creationflags = 0x08000000 if os.name == 'nt' else 0
            subprocess.run(
                [sys.executable, '--tk-dialog', tmp_in, tmp_out],
                capture_output=True,
                creationflags=creationflags,
                timeout=120
            )
            if os.path.exists(tmp_out):
                with open(tmp_out, "r", encoding="utf-8") as f:
                    res = json.load(f)
                if res is not None:
                    return res
        except Exception as e:
            print(f"Error running frozen dialog subprocess: {e}")
        finally:
            for p in (tmp_in, tmp_out):
                try:
                    if os.path.exists(p):
                        os.remove(p)
                except Exception:
                    pass
        return [] if mode == "multiple" else ""

    title_json = json.dumps(title, ensure_ascii=True)
    filetypes_json = json.dumps(filetypes or [("All files", "*.*")], ensure_ascii=True)
    defaultext_json = json.dumps(defaultextension, ensure_ascii=True)
    tmp_out_json = json.dumps(tmp_out, ensure_ascii=True)
    
    script = f'''# -*- coding: utf-8 -*-
import sys, json, os
import tkinter as tk
from tkinter import filedialog

root = tk.Tk()
root.withdraw()
root.attributes("-topmost", True)
root.lift()
root.focus_force()

mode = {repr(mode)}
title = {title_json}
filetypes = {filetypes_json}
defaultext = {defaultext_json}
tmp_out = {tmp_out_json}

try:
    if mode == "multiple":
        res = list(filedialog.askopenfilenames(parent=root, title=title, filetypes=filetypes))
    elif mode == "single":
        res = filedialog.askopenfilename(parent=root, title=title, filetypes=filetypes)
    elif mode == "dir":
        res = filedialog.askdirectory(parent=root, title=title)
    elif mode == "save":
        res = filedialog.asksaveasfilename(parent=root, title=title, defaultextension=defaultext, filetypes=filetypes)
    else:
        res = None
        
    with open(tmp_out, "w", encoding="utf-8") as f:
        json.dump(res, f)
except Exception:
    with open(tmp_out, "w", encoding="utf-8") as f:
        json.dump(None, f)
finally:
    try:
        root.destroy()
    except Exception:
        pass
'''
    python_bin = sys.executable
    if "pythonw.exe" in python_bin.lower():
        python_bin = python_bin.lower().replace("pythonw.exe", "python.exe")
        
    try:
        subprocess.run(
            [python_bin, '-c', script],
            capture_output=True,
            timeout=120
        )
        if os.path.exists(tmp_out):
            with open(tmp_out, "r", encoding="utf-8") as f:
                res = json.load(f)
            try:
                os.remove(tmp_out)
            except Exception:
                pass
            if res is not None:
                return res
    except Exception as e:
        print(f"Error running dialog subprocess: {e}")
        
    return [] if mode == "multiple" else ""

def open_file_dialog(title, filetypes):
    def _fn():
        root = tk.Tk()
        root.withdraw()
        root.attributes('-topmost', True)
        root.lift()
        root.focus_force()
        path = filedialog.askopenfilename(parent=root, title=title, filetypes=filetypes)
        root.destroy()
        return path
    try:
        return _tk_executor.submit(_fn).result(timeout=120)
    except Exception:
        return run_dialog_subprocess("single", title, filetypes)

def open_file_dialog_multiple(title, filetypes):
    def _fn():
        root = tk.Tk()
        root.withdraw()
        root.attributes('-topmost', True)
        root.lift()
        root.focus_force()
        paths = list(filedialog.askopenfilenames(parent=root, title=title, filetypes=filetypes))
        root.destroy()
        return paths
    try:
        return _tk_executor.submit(_fn).result(timeout=120)
    except Exception:
        return run_dialog_subprocess("multiple", title, filetypes)

def open_save_dialog(title, defaultextension, filetypes):
    def _fn():
        root = tk.Tk()
        root.withdraw()
        root.attributes('-topmost', True)
        root.lift()
        root.focus_force()
        path = filedialog.asksaveasfilename(parent=root, title=title, defaultextension=defaultextension, filetypes=filetypes)
        root.destroy()
        return path
    try:
        return _tk_executor.submit(_fn).result(timeout=120)
    except Exception:
        return run_dialog_subprocess("save", title, filetypes, defaultextension)

def open_directory_dialog(title="Выберите папку для сохранения"):
    def _fn():
        root = tk.Tk()
        root.withdraw()
        root.attributes('-topmost', True)
        root.lift()
        root.focus_force()
        path = filedialog.askdirectory(parent=root, title=title)
        root.destroy()
        return path
    try:
        return _tk_executor.submit(_fn).result(timeout=120)
    except Exception:
        return run_dialog_subprocess("dir", title)

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/storage_info', methods=['GET'])
def api_storage_info():
    import shutil
    try:
        usage = shutil.disk_usage(os.path.abspath(os.getcwd()))
        used_gb = round(usage.used / (1024 ** 3), 1)
        free_gb = round(usage.free / (1024 ** 3), 1)
        total_gb = round(usage.total / (1024 ** 3), 1)
        return jsonify({"success": True, "used_gb": used_gb, "free_gb": free_gb, "total_gb": total_gb})
    except Exception as e:
        return jsonify({"success": False, "message": str(e)})

def _probe_adb_port():
    import json
    for p in range(3000, 3010):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                s.settimeout(0.12)
                if s.connect_ex(('127.0.0.1', p)) != 0:
                    continue
            req = urllib.request.Request(f"http://127.0.0.1:{p}/api/health", method="GET")
            with _NO_PROXY_OPENER.open(req, timeout=0.35) as resp:
                if resp.status == 200:
                    data = json.loads(resp.read().decode("utf-8", errors="ignore"))
                    if isinstance(data, dict) and data.get("app") == "bk-adb-panel":
                        return p
        except Exception:
            continue
    return None

@app.route('/api/health', methods=['GET', 'OPTIONS'])
def api_health():
    resp = make_response(jsonify({"ok": True, "app": "bk-ffmpeg-studio", "port": ACTIVE_PORT}))
    resp.headers['Access-Control-Allow-Origin'] = '*'
    resp.headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS'
    return resp

@app.route('/api/peer_url', methods=['GET'])
def api_peer_url():
    p = _probe_adb_port()
    return jsonify({
        "found": p is not None,
        "port": p or 3000,
        "url": f"http://localhost:{p or 3000}"
    })

@app.route('/api/browse_input', methods=['GET'])
def browse_input():
    filter_type = request.args.get('type', 'video')
    if filter_type == 'video':
        filetypes = [("Video files", "*.mp4 *.avi *.mkv *.mov *.wmv")]
    elif filter_type == 'image':
        filetypes = [("Image files", "*.jpg *.jpeg *.png")]
    else:
        filetypes = [("All files", "*.*")]
        
    path = open_file_dialog("Выберите исходный файл", filetypes)
    return jsonify({"path": path})

@app.route('/api/browse_multiple_inputs', methods=['GET'])
def browse_multiple_inputs():
    filter_type = request.args.get('type', 'media')
    if filter_type == 'video':
        filetypes = [("Video files", "*.mp4 *.avi *.mkv *.mov *.wmv")]
    elif filter_type == 'image':
        filetypes = [("Image files", "*.jpg *.jpeg *.png *.webp *.bmp")]
    else:
        filetypes = [("Media files", "*.mp4 *.avi *.mkv *.mov *.wmv *.jpg *.jpeg *.png *.webp *.bmp"), ("All files", "*.*")]
        
    paths = open_file_dialog_multiple("Выберите исходные файлы", filetypes)
    return jsonify({"paths": paths})

@app.route('/api/upload_files', methods=['POST'])
def upload_files():
    import tempfile
    upload_dir = os.path.join(tempfile.gettempdir(), 'ffmpeg_studio_uploads')
    os.makedirs(upload_dir, exist_ok=True)
    
    saved_paths = []
    files = request.files.getlist('files')
    for f in files:
        if f.filename:
            save_path = os.path.join(upload_dir, f.filename)
            f.save(save_path)
            saved_paths.append(save_path)
            
    return jsonify({"paths": saved_paths})

@app.route('/api/browse_output', methods=['GET'])
def browse_output():
    ext = request.args.get('ext', '.mp4')
    path = open_save_dialog("Выберите куда сохранить", ext, [(f"{ext} files", f"*{ext}")])
    return jsonify({"path": path})

@app.route('/api/browse_output_dir', methods=['GET'])
def browse_output_dir():
    path = open_directory_dialog("Выберите папку для сохранения")
    return jsonify({"path": path})

@app.route('/media')
def serve_media():
    path = request.args.get('path')
    if not path or not os.path.exists(path):
        return "Not found", 404
    return send_file(path)

def run_ffmpeg(cmd):
    try:
        creationflags = 0x08000000 if os.name == 'nt' else 0
        process = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=creationflags)
        _, stderr = process.communicate()
        if process.returncode != 0:
            return False, stderr.decode('utf-8', errors='ignore')
        return True, "Успешно!"
    except Exception as e:
        return False, str(e)

@app.route('/api/convert', methods=['POST'])
def convert():
    data = request.json
    inputs = data.get('inputs', [])
    output_dir = data.get('output_dir')
    quality = data.get('quality', '23')
    remove_audio = data.get('remove_audio', False)
    fps = data.get('fps', '')
    scale = data.get('scale', '')
    
    if not inputs or not output_dir:
        return jsonify({"success": False, "message": "Выберите файлы и папку для сохранения"})
        
    errors = []
    
    for input_file in inputs:
        base_name = os.path.basename(input_file)
        name, _ = os.path.splitext(base_name)
        out_name = f"{name}_conv.mp4"
        output_file = os.path.join(output_dir, out_name)
        
        cmd = [FFMPEG_EXE, '-y', '-i', input_file, '-vcodec', 'libx264', '-crf', str(quality)]
        if scale:
            w, h = scale.split(':')
            filter_str = f"scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2"
            cmd.extend(['-vf', filter_str])
        if remove_audio:
            cmd.append('-an')
        if fps:
            cmd.extend(['-r', str(fps)])
        cmd.append(output_file)
        
        success, msg = run_ffmpeg(cmd)
        if not success:
            errors.append(f"Ошибка при обработке {base_name}: {msg}")
            
    if errors:
        return jsonify({"success": False, "message": "\n".join(errors)})
    
    return jsonify({"success": True, "message": "Все файлы успешно сконвертированы!"})

@app.route('/api/split_video', methods=['POST'])
def split_video():
    data = request.json
    tasks = data.get('tasks', [])
    output_dir = data.get('output_dir')
    parts = int(data.get('parts', 4))
    direction = data.get('direction', 'horizontal')
    
    if not tasks or not output_dir:
        return jsonify({"success": False, "message": "Выберите файлы и папку"})
        
    errors = []
    
    for task in tasks:
        input_file = task.get('input')
        custom_names = task.get('custom_names', [])
        
        if not input_file:
            continue
            
        base_name = os.path.splitext(os.path.basename(input_file))[0]
        
        filter_complex = ""
        maps = []
        output_files = []
        
        is_rows = direction in ['rows', 'row', 'horizontal_stripes', 'stripes']
        for i in range(parts):
            if is_rows:
                filter_complex += f"[0:v]crop=iw:ih/{parts}:0:(ih/{parts})*{i}[v{i}];"
            else:
                filter_complex += f"[0:v]crop=iw/{parts}:ih:(iw/{parts})*{i}:0[v{i}];"

            maps.extend(['-map', f'[v{i}]'])
            
            if custom_names and i < len(custom_names) and custom_names[i]:
                part_name = custom_names[i]
            else:
                part_name = f"{base_name}_part{i+1}"
                
            if not part_name.endswith('.mp4'):
                part_name += '.mp4'
                
            output_files.append(os.path.join(output_dir, part_name))
            
        cmd = [FFMPEG_EXE, '-y', '-i', input_file, '-filter_complex', filter_complex[:-1]]
        
        for i in range(parts):
            cmd.extend(['-map', f'[v{i}]', '-vcodec', 'libx264', '-crf', '23', '-an', '-r', '30', output_files[i]])
            
        success, msg = run_ffmpeg(cmd)
        if not success:
            errors.append(f"Ошибка при нарезке {base_name}: {msg}")
            
    if errors:
        return jsonify({"success": False, "message": "\n".join(errors)})
        
    return jsonify({"success": True, "message": "Все файлы успешно разрезаны!"})

VIDEO_EXTENSIONS = {'.mp4', '.avi', '.mkv', '.mov', '.wmv', '.webm', '.flv', '.m4v'}
IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.webp', '.bmp', '.tiff'}

@app.route('/api/split_images', methods=['POST'])
@app.route('/api/split_media', methods=['POST'])
def split_images():
    from PIL import Image
    import tempfile
    import time
    data = request.json or {}
    mode = data.get('mode') # 'custom_lines', 'equal', 'grid', or legacy
    inputs = data.get('inputs', [])
    input_file = data.get('input_file')
    if input_file and input_file not in inputs:
        inputs.insert(0, input_file)
        
    output_dir = data.get('output_dir')
    if not inputs or not output_dir:
        return jsonify({"success": False, "message": "Выберите файлы и папку для сохранения"})
        
    subfolder_mode = data.get('subfolder_mode')
    if not subfolder_mode:
        create_subfolder = data.get('create_subfolder', False)
        subfolder_mode = 'separate' if create_subfolder else 'single'

    custom_format = data.get('format', 'keep') # 'keep', 'png', 'jpg'
    lines = data.get('lines', []) # list of coordinates for custom_lines
    direction = data.get('direction', 'horizontal') # 'horizontal' (horizontal cut lines) or 'vertical'
    parts = data.get('parts')
    if parts is not None:
        try:
            parts = int(parts)
        except Exception:
            parts = 2
            
    saved_files = []
    errors = []
    
    common_subfolder_dir = None
    if subfolder_mode == 'batch_subfolder':
        common_subfolder_dir = os.path.join(output_dir, "нарезка_медиа")
        os.makedirs(common_subfolder_dir, exist_ok=True)
        last_target_dir = common_subfolder_dir
    else:
        last_target_dir = output_dir

    for input_path in inputs:
        if not os.path.exists(input_path):
            continue
            
        base_name = os.path.splitext(os.path.basename(input_path))[0]
        orig_ext = os.path.splitext(input_path)[1].lower()
        is_video = orig_ext in VIDEO_EXTENSIONS
        
        if subfolder_mode == 'batch_subfolder':
            target_dir = common_subfolder_dir
        elif subfolder_mode == 'separate':
            target_dir = os.path.join(output_dir, f"{base_name}_cut")
            os.makedirs(target_dir, exist_ok=True)
            last_target_dir = target_dir
        else: # 'single'
            target_dir = output_dir
            os.makedirs(target_dir, exist_ok=True)
            last_target_dir = target_dir

        try:
            orig_w, orig_h = 0, 0
            
            if is_video:
                # Probe video resolution using temporary frame
                probe_frame = os.path.join(tempfile.gettempdir(), f"probe_dim_{int(time.time()*1000)}.jpg")
                creationflags = 0x08000000 if os.name == 'nt' else 0
                subprocess.run(
                    [FFMPEG_EXE, '-y', '-ss', '0', '-i', input_path, '-vframes', '1', '-q:v', '2', probe_frame],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=creationflags
                )
                if os.path.exists(probe_frame):
                    with Image.open(probe_frame) as pimg:
                        orig_w, orig_h = pimg.size
                    try:
                        os.remove(probe_frame)
                    except Exception:
                        pass
                if not orig_w or not orig_h:
                    orig_w, orig_h = 1920, 1080
            else:
                with Image.open(input_path) as img:
                    orig_w, orig_h = img.size

            slices_boxes = [] # [(x0, y0, x1, y1), ...]
            
            if mode == 'custom_lines':
                h_lines = data.get('h_lines')
                v_lines = data.get('v_lines')
                if h_lines is None and v_lines is None:
                    raw_lines = data.get('lines', [])
                    if direction == 'horizontal':
                        h_lines = raw_lines
                        v_lines = []
                    else:
                        h_lines = []
                        v_lines = raw_lines

                base_w = float(data.get('base_width', 0) or data.get('base_dimension', 0))
                base_h = float(data.get('base_height', 0) or data.get('base_dimension', 0))

                scaled_h_lines = []
                if h_lines:
                    scale_y = (orig_h / base_h) if (base_h > 0 and abs(orig_h - base_h) > 0.5) else 1.0
                    scaled_h_lines = [int(round(float(l) * scale_y)) for l in h_lines]
                    scaled_h_lines = sorted(list(set([l for l in scaled_h_lines if 0 < l < orig_h])))

                scaled_v_lines = []
                if v_lines:
                    scale_x = (orig_w / base_w) if (base_w > 0 and abs(orig_w - base_w) > 0.5) else 1.0
                    scaled_v_lines = [int(round(float(l) * scale_x)) for l in v_lines]
                    scaled_v_lines = sorted(list(set([l for l in scaled_v_lines if 0 < l < orig_w])))

                y_boundaries = [0] + scaled_h_lines + [orig_h]
                x_boundaries = [0] + scaled_v_lines + [orig_w]

                for r in range(len(y_boundaries) - 1):
                    y0 = y_boundaries[r]
                    y1 = y_boundaries[r + 1]
                    for c in range(len(x_boundaries) - 1):
                        x0 = x_boundaries[c]
                        x1 = x_boundaries[c + 1]
                        if x1 > x0 and y1 > y0:
                            slices_boxes.append((x0, y0, x1, y1))
                        
            elif mode == 'grid':
                cols = max(1, int(data.get('grid_cols', 2)))
                rows = max(1, int(data.get('grid_rows', 2)))
                for r in range(rows):
                    y0 = int(round(r * orig_h / rows))
                    y1 = int(round((r + 1) * orig_h / rows))
                    for c in range(cols):
                        x0 = int(round(c * orig_w / cols))
                        x1 = int(round((c + 1) * orig_w / cols))
                        slices_boxes.append((x0, y0, x1, y1))
                        
            elif parts and parts > 1:
                # Equal parts mode:
                # columns = вертикальный разрез на колонки (слева направо, деление ширины)
                # rows = горизонтальный разрез на полосы (сверху вниз, деление высоты)
                is_columns = False
                if direction in ['columns', 'cols', 'col', 'vertical', 'vert', 'width']:
                    is_columns = True
                elif direction in ['rows', 'row', 'horizontal', 'horiz', 'height']:
                    is_columns = False
                elif direction == 'auto':
                    is_columns = (orig_w >= orig_h)

                if is_columns:
                    for idx in range(parts):
                        x0 = int(round(idx * orig_w / parts))
                        x1 = int(round((idx + 1) * orig_w / parts))
                        slices_boxes.append((x0, 0, x1, orig_h))
                else:
                    for idx in range(parts):
                        y0 = int(round(idx * orig_h / parts))
                        y1 = int(round((idx + 1) * orig_h / parts))
                        slices_boxes.append((0, y0, orig_w, y1))
                        
            else:
                # Legacy 50/50 split_mode
                split_mode = data.get('split_mode', 'auto')
                if split_mode == 'auto':
                    is_vert = orig_h > orig_w
                else:
                    is_vert = (split_mode == 'vertical')
                    
                if is_vert:
                    mid = orig_h // 2
                    slices_boxes = [(0, 0, orig_w, mid), (0, mid, orig_w, orig_h)]
                else:
                    mid = orig_w // 2
                    slices_boxes = [(0, 0, mid, orig_h), (mid, 0, orig_w, orig_h)]

            # Save slices: FFmpeg for video, PIL for image
            if is_video:
                filter_complex = []
                cmd = [FFMPEG_EXE, '-y', '-i', input_path]
                for idx, (x0, y0, x1, y1) in enumerate(slices_boxes):
                    w_part = x1 - x0
                    h_part = y1 - y0
                    fc = f"[0:v]crop=w=trunc({w_part}/2)*2:h=trunc({h_part}/2)*2:x=trunc({x0}/2)*2:y=trunc({y0}/2)*2,pad=ceil(iw/2)*2:ceil(ih/2)*2[v{idx}]"
                    filter_complex.append(fc)
                
                cmd.extend(['-filter_complex', ";".join(filter_complex)])
                for idx, (x0, y0, x1, y1) in enumerate(slices_boxes):
                    out_name = f"{base_name}_{idx + 1}.mp4"
                    out_path = os.path.join(target_dir, out_name)
                    cmd.extend([
                        '-map', f'[v{idx}]',
                        '-map', '0:a?',
                        '-c:v', 'libx264',
                        '-crf', '22',
                        '-preset', 'fast',
                        '-c:a', 'aac',
                        '-b:a', '192k',
                        out_path
                    ])
                    
                success, msg = run_ffmpeg(cmd)
                if success:
                    for idx, (x0, y0, x1, y1) in enumerate(slices_boxes):
                        out_name = f"{base_name}_{idx + 1}.mp4"
                        out_path = os.path.join(target_dir, out_name)
                        saved_files.append({
                            "path": out_path,
                            "name": out_name,
                            "width": x1 - x0,
                            "height": y1 - y0,
                            "index": idx + 1,
                            "type": "video"
                        })
                else:
                    errors.append(f"Ошибка при нарезке видео {base_name}: {msg}")
            else:
                target_ext = orig_ext
                if target_ext not in ['.jpg', '.jpeg', '.png', '.webp', '.bmp']:
                    target_ext = '.png'
                if custom_format == 'png':
                    target_ext = '.png'
                elif custom_format == 'jpg':
                    target_ext = '.jpg'

                with Image.open(input_path) as img:
                    for idx, (x0, y0, x1, y1) in enumerate(slices_boxes):
                        if x1 <= x0 or y1 <= y0:
                            continue
                        cropped = img.crop((x0, y0, x1, y1))
                        out_name = f"{base_name}_{idx + 1}{target_ext}"
                        out_path = os.path.join(target_dir, out_name)
                        
                        save_img = cropped
                        if target_ext in ['.jpg', '.jpeg']:
                            if save_img.mode in ['RGBA', 'LA', 'P']:
                                bg = Image.new('RGB', save_img.size, (255, 255, 255))
                                if save_img.mode == 'P':
                                    save_img = save_img.convert('RGBA')
                                bg.paste(save_img, mask=save_img.split()[-1] if save_img.mode == 'RGBA' else None)
                                save_img = bg
                            elif save_img.mode != 'RGB':
                                save_img = save_img.convert('RGB')
                            save_img.save(out_path, format='JPEG', quality=95, subsampling=0)
                        elif target_ext == '.png':
                            save_img.save(out_path, format='PNG', compress_level=3)
                        else:
                            save_img.save(out_path, quality=95)
                            
                        saved_files.append({
                            "path": out_path,
                            "name": out_name,
                            "width": x1 - x0,
                            "height": y1 - y0,
                            "index": idx + 1,
                            "type": "image"
                        })
        except Exception as e:
            errors.append(f"Ошибка при нарезке {base_name}: {str(e)}")
            
    if errors and not saved_files:
        return jsonify({"success": False, "message": "\n".join(errors)})
        
    msg = f"Успешно сохранено частей: {len(saved_files)}!"
    if len(inputs) > 1:
        msg = f"Успешно нарезано файлов: {len(inputs)}, сохранено частей: {len(saved_files)}!"
    if errors:
        msg += f" (Были ошибки: {len(errors)})"
        
    return jsonify({
        "success": True, 
        "message": msg,
        "saved_files": saved_files,
        "output_dir": last_target_dir
    })

@app.route('/api/detect_image_dividers', methods=['POST'])
def detect_image_dividers():
    import numpy as np
    from itertools import groupby
    from operator import itemgetter
    from PIL import Image
    import tempfile
    import time

    data = request.json or {}
    image_path = data.get('image_path')
    direction = data.get('direction', 'horizontal')
    time_sec = float(data.get('time_sec', 0.5))
    
    if not image_path or not os.path.exists(image_path):
        return jsonify({"success": False, "message": "Файл не найден"})
        
    try:
        ext = os.path.splitext(image_path)[1].lower()
        probe_file = image_path
        tmp_cleanup = None
        
        if ext in VIDEO_EXTENSIONS:
            # Grab a frame from the video
            tmp_cleanup = os.path.join(tempfile.gettempdir(), f"vid_divider_{int(time.time()*1000)}.jpg")
            creationflags = 0x08000000 if os.name == 'nt' else 0
            subprocess.run(
                [FFMPEG_EXE, '-y', '-ss', str(time_sec), '-i', image_path, '-vframes', '1', '-q:v', '2', tmp_cleanup],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=creationflags
            )
            if os.path.exists(tmp_cleanup):
                probe_file = tmp_cleanup
            else:
                return jsonify({"success": False, "message": "Не удалось извлечь кадр из видео"})

        with Image.open(probe_file) as img:
            rgb_img = img.convert('RGB')
            arr = np.array(rgb_img)
            h, w, _ = arr.shape
            
            h_lines = []
            v_lines = []
            
            if direction in ['horizontal', 'both', 'all']:
                row_stds = arr.std(axis=1).mean(axis=1)
                candidates = [y for y in range(h) if row_stds[y] < 22]
                for k, g in groupby(enumerate(candidates), lambda ix: ix[0] - ix[1]):
                    grp = list(map(itemgetter(1), g))
                    y0, y1 = grp[0], grp[-1]
                    thick = y1 - y0 + 1
                    mid = (y0 + y1) // 2
                    if mid > h * 0.04 and mid < h * 0.96 and thick >= 2:
                        h_lines.append(int(mid))

            if direction in ['vertical', 'both', 'all']:
                col_stds = arr.std(axis=0).mean(axis=1)
                candidates = [x for x in range(w) if col_stds[x] < 22]
                for k, g in groupby(enumerate(candidates), lambda ix: ix[0] - ix[1]):
                    grp = list(map(itemgetter(1), g))
                    x0, x1 = grp[0], grp[-1]
                    thick = x1 - x0 + 1
                    mid = (x0 + x1) // 2
                    if mid > w * 0.04 and mid < w * 0.96 and thick >= 2:
                        v_lines.append(int(mid))
                        
            if tmp_cleanup and os.path.exists(tmp_cleanup):
                try:
                    os.remove(tmp_cleanup)
                except Exception:
                    pass

            return jsonify({
                "success": True,
                "h_lines": h_lines,
                "v_lines": v_lines,
                "lines": h_lines if direction == 'horizontal' else (v_lines if direction == 'vertical' else h_lines + v_lines),
                "width": w,
                "height": h,
                "direction": direction
            })
    except Exception as e:
        return jsonify({"success": False, "message": str(e)})

@app.route('/api/open_folder', methods=['POST'])
def open_folder():
    data = request.json or {}
    folder = data.get('path')
    if folder and os.path.exists(folder):
        try:
            if os.name == 'nt':
                os.startfile(folder)
            else:
                subprocess.Popen(['xdg-open', folder])
            return jsonify({"success": True})
        except Exception as e:
            return jsonify({"success": False, "message": str(e)})
    return jsonify({"success": False, "message": "Папка не существует"})

@app.route('/api/upload_clipboard', methods=['POST'])
def upload_clipboard():
    import base64
    import tempfile
    import time
    
    data = request.json
    image_data = data.get('image_data')
    if not image_data:
        return jsonify({"success": False, "message": "Данные изображения не переданы"})
        
    try:
        header, encoded = image_data.split(',', 1)
        ext = '.png'
        if 'jpeg' in header or 'jpg' in header:
            ext = '.jpg'
            
        data_bytes = base64.b64decode(encoded)
        
        temp_dir = os.path.join(tempfile.gettempdir(), 'ffmpeg_studio_clipboard')
        os.makedirs(temp_dir, exist_ok=True)
        
        filename = f"pasted_{int(time.time() * 1000)}{ext}"
        filepath = os.path.join(temp_dir, filename)
        
        with open(filepath, 'wb') as f:
            f.write(data_bytes)
            
        return jsonify({"success": True, "path": filepath, "message": "Изображение успешно вставлено"})
    except Exception as e:
        return jsonify({"success": False, "message": f"Ошибка вставки из буфера: {str(e)}"})

@app.route('/api/copy_file_to_clipboard', methods=['POST'])
def copy_file_to_clipboard():
    import base64
    import tempfile
    
    data = request.json
    image_data = data.get('image_data')
    file_name = data.get('file_name', 'edited_image.jpg')
    
    if not image_data:
        return jsonify({"success": False, "message": "Данные изображения не переданы"})
        
    try:
        if not file_name.lower().endswith(('.jpg', '.jpeg')):
            file_name += '.jpg'
            
        header, encoded = image_data.split(',', 1)
        data_bytes = base64.b64decode(encoded)
        
        temp_dir = os.path.join(tempfile.gettempdir(), 'ffmpeg_studio_clipboard')
        os.makedirs(temp_dir, exist_ok=True)
        
        filepath = os.path.join(temp_dir, file_name)
        with open(filepath, 'wb') as f:
            f.write(data_bytes)
            
        safe_path = filepath.replace("'", "''")
        cmd = f"Set-Clipboard -Path '{safe_path}'"
        creationflags = 0x08000000 if os.name == 'nt' else 0
        subprocess.run(["powershell", "-command", cmd], creationflags=creationflags)
        
        return jsonify({
            "success": True, 
            "filename": file_name, 
            "path": filepath,
            "message": f"Файл «{file_name}» скопирован в буфер обмена Windows! 📋"
        })
    except Exception as e:
        return jsonify({"success": False, "message": f"Ошибка системного копирования: {str(e)}"})

@app.route('/api/shutdown', methods=['POST'])
def shutdown():
    threading.Timer(0.5, lambda: os._exit(0)).start()
    return jsonify({"success": True, "message": "Выключение сервера..."})

def get_media_info(file_path):
    info = {
        'width': 1920,
        'height': 1080,
        'duration': 5.0,
        'fps': 30.0,
        'is_video': False,
        'has_audio': False
    }
    if not file_path or not os.path.exists(file_path):
        return info

    ext = os.path.splitext(file_path)[1].lower()
    is_vid = ext in ['.mp4', '.mov', '.avi', '.mkv', '.webm', '.flv', '.ts', '.m4v']
    info['is_video'] = is_vid

    try:
        creationflags = 0x08000000 if os.name == 'nt' else 0
        cmd = [
            'ffprobe', '-v', 'error',
            '-show_entries', 'format=duration:stream=width,height,r_frame_rate,codec_type',
            '-of', 'json', file_path
        ]
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=creationflags, timeout=5)
        if res.returncode == 0:
            import json
            data = json.loads(res.stdout.decode('utf-8', errors='ignore'))
            for stream in data.get('streams', []):
                if stream.get('codec_type') == 'video':
                    if stream.get('width'): info['width'] = int(stream['width'])
                    if stream.get('height'): info['height'] = int(stream['height'])
                    r_fps = stream.get('r_frame_rate', '')
                    if '/' in r_fps:
                        num, den = r_fps.split('/')
                        if float(den) > 0:
                            calc_fps = round(float(num) / float(den), 2)
                            if 10 <= calc_fps <= 120:
                                info['fps'] = calc_fps
                elif stream.get('codec_type') == 'audio':
                    info['has_audio'] = True

            fmt_dur = data.get('format', {}).get('duration')
            if fmt_dur:
                try:
                    info['duration'] = round(float(fmt_dur), 2)
                except Exception:
                    pass
            return info
    except Exception:
        pass

    if is_vid:
        try:
            import re
            creationflags = 0x08000000 if os.name == 'nt' else 0
            res = subprocess.run(
                [FFMPEG_EXE, '-hide_banner', '-i', file_path],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                creationflags=creationflags,
                timeout=5
            )
            txt = res.stderr.decode('utf-8', errors='ignore')
            dur_m = re.search(r'Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)', txt)
            if dur_m:
                h, m, s = dur_m.groups()
                info['duration'] = round(int(h) * 3600 + int(m) * 60 + float(s), 2)
            vid_m = re.search(r'Stream\s+#.*?: Video:.*?\b(\d{2,5})x(\d{2,5})\b', txt)
            if vid_m:
                info['width'], info['height'] = int(vid_m.group(1)), int(vid_m.group(2))
            fps_m = re.search(r'(\d+(?:\.\d+)?)\s*fps', txt)
            if fps_m:
                calc_fps = float(fps_m.group(1))
                if 10 <= calc_fps <= 120:
                    info['fps'] = round(calc_fps, 2)
            if re.search(r'Stream\s+#.*?: Audio:', txt):
                info['has_audio'] = True
            if dur_m or vid_m:
                return info
        except Exception:
            pass

    if not is_vid:
        try:
            with Image.open(file_path) as img:
                info['width'], info['height'] = img.size
                info['duration'] = 5.0
        except Exception:
            pass

    return info

@app.route('/api/media_info', methods=['POST'])
def api_media_info():
    data = request.json or {}
    path = data.get('path')
    if not path or not os.path.exists(path):
        return jsonify({"success": False, "message": "Файл не найден"})
    info = get_media_info(path)
    return jsonify({"success": True, "info": info})

@app.route('/api/build_seamless_concat', methods=['POST'])
def build_seamless_concat():
    data = request.json or {}
    items = data.get('items', [])
    loop_count = max(1, int(data.get('loop_count', 1)))
    target_w = int(data.get('target_w', 0))
    target_h = int(data.get('target_h', 0))
    fps = int(data.get('fps', 30))
    fit_mode = data.get('fit_mode', 'cover')
    remove_audio = data.get('remove_audio', True)
    output_dir = data.get('output_dir')

    if not items or not output_dir:
        return jsonify({"success": False, "message": "Выберите файлы и папку для сохранения"})

    if not os.path.exists(output_dir):
        try:
            os.makedirs(output_dir, exist_ok=True)
        except Exception as e:
            return jsonify({"success": False, "message": f"Не удалось создать папку: {str(e)}"})

    # Определение целевого разрешения
    if target_w <= 0 or target_h <= 0:
        for it in items:
            p = it.get('path')
            if p and os.path.exists(p):
                info = get_media_info(p)
                if info.get('width') and info.get('height'):
                    target_w = info['width']
                    target_h = info['height']
                    if it.get('type') == 'video':
                        break

    if target_w <= 0 or target_h <= 0:
        target_w, target_h = 1920, 1080

    target_w = (target_w // 2) * 2
    target_h = (target_h // 2) * 2

    sequence = items * loop_count
    cmd = [FFMPEG_EXE, '-y']
    filter_complex = []
    v_tags = []

    import time
    for idx, item in enumerate(sequence):
        path = item.get('path')
        if not path or not os.path.exists(path):
            continue

        ext = os.path.splitext(path)[1].lower()
        is_vid = item.get('type') == 'video' or ext in ['.mp4', '.mov', '.avi', '.mkv', '.webm', '.flv', '.ts', '.m4v']
        dur = float(item.get('duration', 5.0))

        if is_vid:
            cmd.extend(['-i', path])
        else:
            cmd.extend(['-loop', '1', '-t', str(dur), '-i', path])

        if fit_mode == 'contain':
            fc = f"[{idx}:v]scale={target_w}:{target_h}:force_original_aspect_ratio=decrease,pad={target_w}:{target_h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps={fps},format=yuv420p[v{idx}]"
        else:
            fc = f"[{idx}:v]scale={target_w}:{target_h}:force_original_aspect_ratio=increase,crop={target_w}:{target_h},setsar=1,fps={fps},format=yuv420p[v{idx}]"

        filter_complex.append(fc)
        v_tags.append(f"[v{idx}]")

    if not v_tags:
        return jsonify({"success": False, "message": "Нет доступных файлов для обработки"})

    filter_complex.append(f"{''.join(v_tags)}concat=n={len(v_tags)}:v=1:a=0[vout]")

    timestamp = int(time.time())
    out_name = f"seamless_concat_{target_w}x{target_h}_{timestamp}.mp4"
    out_path = os.path.join(output_dir, out_name)

    cmd.extend([
        '-filter_complex', ";".join(filter_complex),
        '-map', '[vout]',
        '-c:v', 'libx264',
        '-crf', '20',
        '-preset', 'fast',
        '-pix_fmt', 'yuv420p',
        '-an',
        '-movflags', '+faststart',
        out_path
    ])

    success, msg = run_ffmpeg(cmd)
    if not success:
        return jsonify({"success": False, "message": f"Ошибка FFmpeg при склейке: {msg}"})

    return jsonify({
        "success": True,
        "output_path": out_path,
        "output_dir": output_dir,
        "message": f"Ролик «{out_name}» успешно создан без черных вспышек!"
    })

@app.route('/api/build_split_screen', methods=['POST'])
def build_split_screen():
    data = request.json or {}
    slot1 = data.get('slot1', {})
    slot2 = data.get('slot2', {})
    canvas_w = int(data.get('canvas_w', 1920))
    canvas_h = int(data.get('canvas_h', 1080))
    layout = data.get('layout', 'horizontal_50_50')
    fit_mode = data.get('fit_mode', 'cover')
    duration_mode = data.get('duration_mode', 'video_dur')
    custom_duration = float(data.get('custom_duration', 10.0))
    fps = int(data.get('fps', 30))
    output_dir = data.get('output_dir')

    p1 = slot1.get('path')
    p2 = slot2.get('path')

    if not p1 or not p2 or not os.path.exists(p1) or not os.path.exists(p2) or not output_dir:
        return jsonify({"success": False, "message": "Выберите файлы для обеих зон и папку сохранения"})

    if not os.path.exists(output_dir):
        try:
            os.makedirs(output_dir, exist_ok=True)
        except Exception as e:
            return jsonify({"success": False, "message": f"Не удалось создать папку: {str(e)}"})

    canvas_w = (max(100, canvas_w) // 2) * 2
    canvas_h = (max(100, canvas_h) // 2) * 2

    # Определение длительности
    duration = 10.0
    info1 = get_media_info(p1)
    info2 = get_media_info(p2)

    if duration_mode == 'custom':
        duration = max(1.0, custom_duration)
    else:
        v_durations = []
        if info1.get('is_video') and info1.get('duration'):
            v_durations.append(info1['duration'])
        if info2.get('is_video') and info2.get('duration'):
            v_durations.append(info2['duration'])
        if v_durations:
            duration = max(v_durations)
        else:
            duration = max(1.0, custom_duration)

    duration = round(duration, 2)

    # Геометрия зон
    s1 = slot1
    s2 = slot2

    if layout == 'horizontal_swap':
        s1, s2 = slot2, slot1
        layout = 'horizontal_50_50'
    elif layout == 'vertical_swap':
        s1, s2 = slot2, slot1
        layout = 'vertical_50_50'

    if layout == 'horizontal_60_40':
        w1 = (int(round(canvas_w * 0.6)) // 2) * 2
        w2 = canvas_w - w1
        h1, h2 = canvas_h, canvas_h
        x1, y1 = 0, 0
        x2, y2 = w1, 0
    elif layout == 'horizontal_40_60':
        w1 = (int(round(canvas_w * 0.4)) // 2) * 2
        w2 = canvas_w - w1
        h1, h2 = canvas_h, canvas_h
        x1, y1 = 0, 0
        x2, y2 = w1, 0
    elif layout == 'vertical_50_50':
        h1 = (canvas_h // 4) * 2
        h2 = canvas_h - h1
        w1, w2 = canvas_w, canvas_w
        x1, y1 = 0, 0
        x2, y2 = 0, h1
    elif layout == 'vertical_60_40':
        h1 = (int(round(canvas_h * 0.6)) // 2) * 2
        h2 = canvas_h - h1
        w1, w2 = canvas_w, canvas_w
        x1, y1 = 0, 0
        x2, y2 = 0, h1
    elif layout == 'vertical_40_60':
        h1 = (int(round(canvas_h * 0.4)) // 2) * 2
        h2 = canvas_h - h1
        w1, w2 = canvas_w, canvas_w
        x1, y1 = 0, 0
        x2, y2 = 0, h1
    else: # horizontal_50_50
        w1 = (canvas_w // 4) * 2
        w2 = canvas_w - w1
        h1, h2 = canvas_h, canvas_h
        x1, y1 = 0, 0
        x2, y2 = w1, 0

    import time
    cmd = [FFMPEG_EXE, '-y']

    ext1 = os.path.splitext(s1['path'])[1].lower()
    is_s1_vid = s1.get('type') == 'video' or ext1 in ['.mp4', '.mov', '.avi', '.mkv', '.webm', '.flv', '.ts', '.m4v']

    ext2 = os.path.splitext(s2['path'])[1].lower()
    is_s2_vid = s2.get('type') == 'video' or ext2 in ['.mp4', '.mov', '.avi', '.mkv', '.webm', '.flv', '.ts', '.m4v']

    if is_s1_vid:
        cmd.extend(['-stream_loop', '-1', '-i', s1['path']])
    else:
        cmd.extend(['-loop', '1', '-i', s1['path']])

    if is_s2_vid:
        cmd.extend(['-stream_loop', '-1', '-i', s2['path']])
    else:
        cmd.extend(['-loop', '1', '-i', s2['path']])

    if fit_mode == 'contain':
        f1 = f"[0:v]scale={w1}:{h1}:force_original_aspect_ratio=decrease,pad={w1}:{h1}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps={fps}[s1];"
        f2 = f"[1:v]scale={w2}:{h2}:force_original_aspect_ratio=decrease,pad={w2}:{h2}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps={fps}[s2];"
    else:
        f1 = f"[0:v]scale={w1}:{h1}:force_original_aspect_ratio=increase,crop={w1}:{h1},setsar=1,fps={fps}[s1];"
        f2 = f"[1:v]scale={w2}:{h2}:force_original_aspect_ratio=increase,crop={w2}:{h2},setsar=1,fps={fps}[s2];"

    filter_complex = (
        f"color=c=black:s={canvas_w}x{canvas_h}:r={fps}:d={duration}[bg];"
        f"{f1}{f2}"
        f"[bg][s1]overlay=x={x1}:y={y1}:shortest=1[bg1];"
        f"[bg1][s2]overlay=x={x2}:y={y2}:shortest=1[vout]"
    )

    timestamp = int(time.time())
    out_name = f"split_screen_{canvas_w}x{canvas_h}_{timestamp}.mp4"
    out_path = os.path.join(output_dir, out_name)

    cmd.extend([
        '-filter_complex', filter_complex,
        '-map', '[vout]',
        '-t', str(duration),
        '-c:v', 'libx264',
        '-crf', '20',
        '-preset', 'fast',
        '-pix_fmt', 'yuv420p',
        '-an',
        '-movflags', '+faststart',
        out_path
    ])

    success, msg = run_ffmpeg(cmd)
    if not success:
        return jsonify({"success": False, "message": f"Ошибка FFmpeg при сборке сплит-экрана: {msg}"})

    return jsonify({
        "success": True,
        "output_path": out_path,
        "output_dir": output_dir,
        "message": f"Сплит-ролик «{out_name}» ({canvas_w}×{canvas_h}, {duration}с) успешно создан!"
    })

def _is_port_free(p):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.15)
        if s.connect_ex(('127.0.0.1', p)) == 0:
            return False
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sb:
            sb.bind(('0.0.0.0', p))
        return True
    except OSError:
        return False

def run_app():
    global ACTIVE_PORT
    port = 5000
    for p in range(5000, 5010):
        if _is_port_free(p):
            port = p
            break
    ACTIVE_PORT = port
    print(f"Starting FFmpeg Studio on http://127.0.0.1:{port}")
    app.run(host='0.0.0.0', port=port, threaded=True)

if __name__ == '__main__':
    if len(sys.argv) >= 4 and sys.argv[1] == '--tk-dialog':
        _exec_tk_dialog_cli(sys.argv[2], sys.argv[3])
        sys.exit(0)
    run_app()
