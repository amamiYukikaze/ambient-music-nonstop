"""Native offline ACE Music Flash adapter. CLI lives outside configurable model folders."""
import hashlib
import subprocess
import time
from pathlib import Path
from .config import PROJECT

ID = 'ace-music-v1-flash'
REVISION = '992ec990d757354e82d0854ef2a00e7950a8c6c6'
DEFAULT_QUANT = 'Q4_0'
# filename, byte count, pinned LFS SHA256, conservative VRAM tier (GB)
WEIGHTS = {
    'Q4_0': ('ace-music-v1-flash-q4_0.gguf', 4889678528, '6c29a9a25f1f4f4d303f36437f0a7055d4ecffcedb7d6a8885d61370fb66b9b3', 8),
    'Q8_0': ('ace-music-v1-flash-q8_0.gguf', 6772986560, 'ba4214d5165a7868c36971936d96da79d521d120c6bbadaa79bf7952400ea485', 12),
    'F16': ('ace-music-v1-flash-f16.gguf', 10301629120, 'cc6ab39500275742269dd358fd52e9b02daf8dd08facd5465b8a8ee8ff0efb86', 16),
}
ENGINE = 'audio-v0.9.8-mr3-acemusic'
BIN = PROJECT/'tools'/ENGINE
CLI = BIN/'audiocpp_cli.exe'
CLI_SHA = 'cc5dfe2c8c54484f52186d889c741b29dd7d833ae623792c2754dcc79e336148'

def selected(models):
    if not isinstance(models,list) or len(models)!=2 or models[0]!=ID or not isinstance(models[1],str) or models[1] not in WEIGHTS:
        raise ValueError('请选择 ACE Music v1 Flash 的 Q4_0、Q8_0 或 F16 权重')
    return models[1]

def required(folder, quantization):
    return [folder/WEIGHTS[quantization][0], CLI, *(BIN/n for n in (
        'ggml.dll','ggml-base.dll','ggml-cuda.dll','cudart64_13.dll',
        'cufft64_12.dll','cublas64_13.dll','cublasLt64_13.dll'))]

def command(req, output):
    return [str(CLI),'--task','gen','--family','ace_music','--model',
            str(Path(req['model_root'])/WEIGHTS[req['quantization']][0]),'--backend','cuda','--threads','6',
            '--session-option','mem_saver=true','--text',req['prompt'],
            '--request-option',f"duration_sec={int(req['duration'])}",
            '--seed',str(int(req['seed'])),'--out-format','float32','--output-gain-db','-6',
            '--out',str(output),'--log']

def terms_accepted():
    import os
    try:
        return Path(os.environ['ROOSTONE_ACE_RECEIPT']).read_text('ascii') == 'a1a67b8bb86ac2b13a203a5029acf119c79b72f6e7c8715d848d5fe1316a4f16:' + REVISION
    except (KeyError, OSError, UnicodeError):
        return False


def require_terms():
    if not terms_accepted():
        raise ValueError('请先阅读并接受 ACE Music 社区许可及附录 A 使用政策')


def render(owner, req, log_path):
    require_terms()
    from .provisioning import check_notices
    check_notices(Path(req['model_root']))
    from .models import MODELS
    from .qc import probe
    start=time.monotonic()
    if hashlib.sha256(CLI.read_bytes()).hexdigest()!=CLI_SHA:
        return dict(success=False,error_code='model_load_error',error='audio.cpp CLI checksum mismatch')
    output=Path(req['output'])/'flash.wav'
    output.unlink(missing_ok=True)
    # The producer owns the actual GPU process so pause/quit/timeout can terminate it.
    with log_path.open('ab') as log:
        process=subprocess.Popen(command(req,output),cwd=BIN,stdout=log,stderr=log,
                                 creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        owner.process=process
        try:
            if owner.stop.is_set():process.terminate()
            code=process.wait(timeout=1800)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
            raise RuntimeError('worker_timeout: ACE Music Flash')
        finally:
            owner.process=None
    if code or not output.is_file():
        return dict(success=False,error_code='generation_error',error=f'ACE Music Flash exited {code}')
    info=probe(output)
    if info['channels']!=2 or info['sample_rate']!=48000:
        return dict(success=False,error_code='generation_error',error='Expected 48 kHz stereo')
    return dict(success=True,model=MODELS[ID]['name'],model_variant=ID,model_revision=REVISION,
                engine=ENGINE,quantization=req['quantization'],memory_saver=True,reference_audio_used=False,output_gain_db=-6,
                seed=req['seed'],duration_requested=req['duration'],elapsed_seconds=time.monotonic()-start,
                path=str(output),**info)
