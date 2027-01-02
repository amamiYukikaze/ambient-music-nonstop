"""Wizard contract test. No GPU, producer, audio, or writes to an existing library."""
from pathlib import Path
import json, os, sys, tempfile, logging
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "solo"))
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp).resolve()
    os.environ["AMBIENT_DATA_DIR"] = str(root)
    from server import database as db, config, preferences, provisioning, flash
    with patch.object(flash,'terms_accepted',return_value=False):
        try:provisioning.begin_first(str(root/'Library'),{},[])
        except ValueError as e:assert 'ACE Music' in str(e)
        else:raise AssertionError('first render before consent')
    flash.terms_accepted=lambda:True  # This process only; no real receipt.
    assert config.DATA == root
    with patch("server.builtin_assets.repair_builtins"):
        db.initialize()
    setup = preferences.read_config()["setup"]
    setup.update(complete=False, models_verified=True, models=[flash.ID,"Q4_0"],
                 hardware={"ace":True,"gpus":[{"vram_gb":8}]})
    preferences.update_config(setup=setup)
    weights = {key:100 if key=="lofi" else 0 for key in config.STYLE_MAP}
    with patch.object(provisioning,"model_status",return_value=[dict(id=flash.ID,installed=True)]), \
         patch.object(provisioning,"flash_supported",return_value=True), \
         patch.object(flash,"render",side_effect=AssertionError("render forbidden")):
        status = provisioning.begin_first(str(root/"Library"),weights,["lofi"])
        job = db.rows("SELECT id,status,params FROM jobs")[0]
        params = json.loads(job["params"])
        assert job["status"] == "queued" and status["setup"]["first_job"] == job["id"]
        assert params["duration"] == 180 and params["quantization"] == "Q4_0"
        assert not status["setup"]["complete"] and not db.settings()["auto_generate"]
        with db.connection() as c:
            c.execute("UPDATE jobs SET status='done' WHERE id=?",(job["id"],))
        assert not provisioning.setup_status()["setup"]["complete"]
        # Only a simulated matching, playable database row unlocks the next step.
        with db.connection() as c:
            c.execute("INSERT INTO tracks VALUES (?, 'lofi','fixture','stub',180,1,0,'ready','', '{}',NULL,NULL)",(job["id"],))
        assert provisioning.setup_status()["setup"]["complete"] and db.settings()["auto_generate"]
        assert len(db.rows("SELECT id FROM jobs")) == 1
    for h in logging.getLogger("ambient").handlers:h.close()
    print("PASS 180s queued, no render, completion gated on simulated ready row")
