"""
Gives each build session the files it made (rule 65; scripts/lanes.json).

A session may add any new file, but once that file is in main the check would call it M's. M runs this after every
merge of session work: it walks main's merges, finds which session's branch first added each file, and adds the file
to that session's list in scripts/lanes.json. Files in a lanes folder or a test folder are already allowed.

    python3 scripts/lanes-own.py          # update scripts/lanes.json
"""
import subprocess, re, json, collections
def git(*a): return subprocess.run(['git',*a],capture_output=True,text=True,check=True).stdout
start = git('log','--diff-filter=A','--format=%H','--','scripts/lanes.json').split()[-1]
seen=set(); owner={}  # file -> lane
def lane_of(msg):
    m=re.search(r"\b(m[1-5])/[\w.-]+",msg); return m.group(1) if m else None
def walk(tip, stop):
    # first-parent merges between stop and tip, oldest first
    for line in reversed(git('log','--first-parent','--merges','--format=%H %P|%s',f'{stop}..{tip}').splitlines()):
        head,subj=line.split('|',1); h,*ps=head.split()
        if len(ps)<2: continue
        p1,p2=ps[0],ps[1]
        # which branch was merged in? skip merges of main into a branch
        if re.search(r"origin/main|branch 'main'",subj): continue
        lane=lane_of(subj)
        if lane:
            for c in git('rev-list','--no-merges',p2,f'^{p1}').split():
                if c in seen: continue
                seen.add(c)
                for f in git('show','--diff-filter=A','--name-only','--format=',c).split('\n'):
                    if f and f not in owner: owner[f]=lane
        else:
            walk(p2,p1)
walk('origin/main',start)
import fnmatch, os
HERE = os.path.dirname(os.path.abspath(__file__))
PATH = os.path.join(HERE, 'lanes.json')
MAP = json.load(open(PATH, encoding='utf-8'))
added = 0
for f, lane in sorted(owner.items()):
    if not os.path.exists(os.path.join(HERE, '..', f)): continue
    if re.search(r'/lanes/m[1-5]\.', f) or re.match(r'(apps|packages)/[^/]+/test/', f): continue
    if any(fnmatch.fnmatchcase(f, p) for p in MAP[lane]['files']): continue
    MAP[lane]['files'].append(f); added += 1
with open(PATH, 'w', encoding='utf-8') as out:
    json.dump(MAP, out, indent=2, ensure_ascii=False); out.write('\n')
print(f'{added} files given to the sessions that made them')
