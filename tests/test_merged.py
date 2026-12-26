from pathlib import Path
import unittest, tempfile
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from build import ROOT, publish_colocheck

class TimingView(unittest.TestCase):
    def test_published_view(self):
        with tempfile.TemporaryDirectory() as tmp:
            publish_colocheck(ROOT, Path(tmp))
            page = (Path(tmp) / 'colocheck/index.html').read_text()
            self.assertIn('https://coolcode.ca/edge-map/colocheck/',page)
            self.assertEqual(page.count('/assets/tool-metrics.js'),1)
            self.assertIn('data-tool-id="colocheck"',page)
            self.assertTrue((Path(tmp) / 'colocheck/data/locations.json').is_file())
