# Push to GitHub from an Android phone (Termux)

Install Termux from F-Droid or GitHub (the Play Store build is often outdated).

## 1. Tools and storage access
```sh
pkg update -y && pkg upgrade -y
pkg install -y git gh unzip
termux-setup-storage        # tap Allow
```

## 2. Unzip the project (download nikhilpulse-ai.zip first)
```sh
cd ~
cp ~/storage/downloads/nikhilpulse-ai.zip .
unzip -q nikhilpulse-ai.zip
cd nikhilpulse-ai
ls -a                       # you should see .github, backend, frontend
```

## 3. Identify yourself and log in
```sh
git config --global user.name "Nikhil Chary Sriramoju"
git config --global user.email "YOUR_GITHUB_EMAIL"
gh auth login -h github.com -p https -w -s workflow
```
Copy the one-time code, open https://github.com/login/device and paste it.
The `workflow` scope is required because the project contains a GitHub Actions file.

## 4. Commit and push
```sh
git init -b main
git add .
git status | grep -E "\.env$" && echo "STOP: do not commit .env"
git commit -m "feat: NikhilPulse AI v4.0"
gh repo create Nikhil-creat/nikhilpulse-ai --public --source=. --remote=origin --push \
  --description "Privacy-first screen-time and eye-ergonomics platform: FastAPI, Next.js, CNN, RAG, agents, Docker"
gh repo edit --add-topic fastapi,nextjs,computer-vision,rag,ai-agents,onnx,docker
```

## 5. Watch CI (it builds Docker and runs the browser test for you)
```sh
gh run watch
gh run view --log-failed    # only if something is red; copy this output to debug
```

## Updating later
```sh
cd ~/nikhilpulse-ai
git add -A && git commit -m "fix: describe the change" && git push
```

## Common errors
| Message | Fix |
|---|---|
| `refusing to allow an OAuth App to create or update workflow` | `gh auth refresh -h github.com -s workflow`, then `git push` |
| `Name already exists on this account` | `git remote add origin https://github.com/Nikhil-creat/nikhilpulse-ai.git && git push -u origin main` (only if that repo is empty) |
| `detected dubious ownership` | Work inside `~`, not inside shared storage |
| `storage/downloads: No such file` | Run `termux-setup-storage` again |

A phone cannot run the Docker stack. Run it on a laptop with `./setup.sh`.
