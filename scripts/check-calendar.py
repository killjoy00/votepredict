from pathlib import Path
import runpy, base64, gzip, sys
sys.argv=['scripts/collect-closeout.py','senate']
runpy.run_path(sys.argv[0],run_name='__main__')
raw=Path('collected/senate.json').read_bytes()
encoded=base64.b64encode(gzip.compress(raw,mtime=0)).decode()
for i in range(0,len(encoded),6000): print('PUBLIC senate',i,encoded[i:i+6000])
