"""Compress one authenticated archive image into the local acceptance cache."""

import importlib.util
import sys
from pathlib import Path

script = Path(__file__).with_name("build-public-archive.py")
spec = importlib.util.spec_from_file_location("archive_media", script)
formats = importlib.util.module_from_spec(spec)
spec.loader.exec_module(formats)
source, destination = map(Path, sys.argv[1:3])
formats.render_image(source, destination, sys.argv[3] == "cover")
formats.validate_media(destination)
