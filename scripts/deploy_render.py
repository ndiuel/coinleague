#!/usr/bin/env python3
"""Create a public GitHub repo, push CoinLeague, and deploy it on Render.

Required environment variables:
  GITHUB_TOKEN     GitHub classic PAT with `repo` scope (or fine-grained with
                   repository creation + contents write)
  RENDER_API_KEY   Render API key (Account Settings -> API Keys)

Optional:
  COINGECKO_API_KEY  CoinGecko Demo/Pro key (server-side only)
  COINGECKO_PLAN     demo (default) or pro

The script is idempotent where possible: an existing empty repo is reused, an
existing coinleague-db Postgres is reused, and an existing coinleague service
is updated and redeployed. It never writes a token into the git remote or repo.
"""
from __future__ import annotations

import base64
import json
import os
import secrets
import subprocess
import sys
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
GH_API = "https://api.github.com"
RENDER_API = "https://api.render.com/v1"
STATE_FILE = Path(os.environ.get("TEMP", "/tmp")) / "coinleague-render-state.json"
ADMIN_TOKEN_FILE = Path(os.environ.get("TEMP", "/tmp")) / "coinleague-render-admin-token.txt"

GH_TOKEN = (os.environ.get("GITHUB_TOKEN") or "").strip()
RENDER_KEY = (os.environ.get("RENDER_API_KEY") or "").strip()
COINGECKO_KEY = (os.environ.get("COINGECKO_API_KEY") or "").strip()
COINGECKO_PLAN = (os.environ.get("COINGECKO_PLAN") or "demo").strip().lower()

if not GH_TOKEN or not RENDER_KEY:
    print("GITHUB_TOKEN and RENDER_API_KEY are required.")
    sys.exit(2)


def log(message: str) -> None:
    print(message, flush=True)


def gh(method: str, path: str, **kwargs):
    headers = {
        "Authorization": f"Bearer {GH_TOKEN}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    return requests.request(method, GH_API + path, headers=headers, timeout=60, **kwargs)


def render(method: str, path: str, **kwargs):
    headers = {"Authorization": f"Bearer {RENDER_KEY}", "Accept": "application/json"}
    response = requests.request(method, RENDER_API + path, headers=headers, timeout=120, **kwargs)
    if response.status_code >= 400:
        log(f"Render {method} {path} -> {response.status_code}: {response.text[:700]}")
    return response


def unwrap_list(data, key: str):
    if isinstance(data, dict):
        data = data.get("items") or data.get("data") or []
    result = []
    for item in data or []:
        if isinstance(item, dict) and key in item:
            result.append(item[key])
        else:
            result.append(item)
    return result


def run_git(args, token=False, login=None):
    env = os.environ.copy()
    if token:
        # GitHub smart HTTP wants Basic auth for git operations. Keep the
        # token out of argv and out of .git/config.
        basic = base64.b64encode(f"{login or 'x-access-token'}:{GH_TOKEN}".encode()).decode()
        env["GIT_CONFIG_COUNT"] = "1"
        env["GIT_CONFIG_KEY_0"] = "http.extraHeader"
        env["GIT_CONFIG_VALUE_0"] = f"Authorization: Basic {basic}"
    return subprocess.run(
        ["git", *args],
        cwd=str(ROOT),
        env=env,
        capture_output=True,
        text=True,
    )


def github_repo():
    user = gh("GET", "/user")
    if user.status_code != 200:
        log("GitHub authentication failed. Check GITHUB_TOKEN.")
        log(user.text[:500])
        sys.exit(3)
    login = user.json()["login"]
    log(f"GitHub user: {login}")

    candidates = ["coinleague", "coinleague-longtail", "coinleague-hackathon"]
    chosen = None
    for name in candidates:
        existing = gh("GET", f"/repos/{login}/{name}")
        if existing.status_code == 200:
            info = existing.json()
            if info.get("owner", {}).get("login") == login and info.get("size", 0) == 0:
                if info.get("private"):
                    patch = gh("PATCH", f"/repos/{login}/{name}", json={"private": False})
                    if patch.status_code != 200:
                        log(f"Could not make {name} public: {patch.text[:300]}")
                        continue
                    info = gh("GET", f"/repos/{login}/{name}").json()
                chosen = info
                log(f"Reusing empty repository {chosen['full_name']}")
                break
            log(f"Repository {login}/{name} already exists with content; trying another name.")
            continue

        response = gh(
            "POST",
            "/user/repos",
            json={
                "name": name,
                "description": "Fantasy crypto leagues with real CoinGecko prices, virtual cash and Solana Devnet receipts.",
                "private": False,
                "auto_init": False,
                "has_issues": True,
                "has_wiki": False,
            },
        )
        if response.status_code == 201:
            chosen = response.json()
            log(f"Created public repository {chosen['full_name']}")
            break
        if response.status_code == 422:
            log(f"Repository {login}/{name} could not be created (name conflict); trying another name.")
            continue
        log(f"GitHub repo lookup/creation failed: {response.status_code} {response.text[:500]}")
        sys.exit(3)

    if not chosen:
        log("Could not create or find an empty public repository.")
        sys.exit(3)

    repo_url = chosen["html_url"]
    clone_url = f"https://github.com/{chosen['full_name']}.git"
    return login, chosen["name"], repo_url, clone_url


def push_repo(clone_url: str, login: str):
    status = run_git(["status", "--porcelain"])
    if status.stdout.strip():
        log("Working tree is not clean. Commit changes before deploying:")
        log(status.stdout[:1000])
        sys.exit(4)
    branch = run_git(["rev-parse", "--abbrev-ref", "HEAD"]).stdout.strip() or "master"
    run_git(["remote", "remove", "origin"])
    added = run_git(["remote", "add", "origin", clone_url])
    if added.returncode != 0:
        log(f"Could not add git remote: {added.stderr[:500]}")
        sys.exit(4)
    log(f"Pushing branch {branch} ...")
    pushed = run_git(["push", "-u", "origin", f"HEAD:{branch}"], token=True, login=login)
    if pushed.returncode != 0:
        log("Git push failed:")
        log((pushed.stderr or pushed.stdout)[:1500].replace(GH_TOKEN, "[redacted]"))
        sys.exit(4)
    log(f"Pushed to {clone_url}")
    return branch


def render_owner():
    response = render("GET", "/owners?limit=50")
    if response.status_code != 200:
        log("Render authentication failed. Check RENDER_API_KEY.")
        sys.exit(5)
    owners = unwrap_list(response.json(), "owner")
    if not owners:
        log("No Render workspace found for this API key.")
        sys.exit(5)
    owner = next((item for item in owners if item.get("type") == "user"), owners[0])
    log(f"Render workspace: {owner.get('name')} ({owner.get('id')})")
    return owner["id"]


def render_postgres(owner_id: str):
    response = render("GET", "/postgres?limit=100")
    databases = unwrap_list(response.json(), "postgres") if response.status_code == 200 else []
    database = next(
        (
            item for item in databases
            if item.get("name") == "coinleague-db"
            and (not item.get("owner") or item["owner"].get("id") == owner_id)
        ),
        None,
    )
    if database is None:
        log("Creating Render Postgres (free, 1 GB, 30-day limit) ...")
        created = render(
            "POST",
            "/postgres",
            json={
                "name": "coinleague-db",
                "ownerId": owner_id,
                "plan": "free",
                "region": "oregon",
                "version": "16",
                "databaseName": "coinleague",
                "databaseUser": "coinleague",
            },
        )
        if created.status_code not in (200, 201):
            log("Could not create Postgres. If the workspace already has a free database, delete it or upgrade it and retry.")
            sys.exit(6)
        payload = created.json()
        database = payload.get("postgres", payload)

    db_id = database["id"]
    log(f"Postgres: {database.get('name')} ({db_id}) status={database.get('status')}")
    deadline = time.time() + 300
    while database.get("status") != "available":
        if time.time() > deadline:
            log(f"Postgres did not become available (status={database.get('status')}).")
            sys.exit(6)
        time.sleep(5)
        refreshed = render("GET", f"/postgres/{db_id}")
        if refreshed.status_code != 200:
            log("Could not read Postgres status.")
            sys.exit(6)
        database = refreshed.json().get("postgres", refreshed.json())
        log(f"  Postgres status: {database.get('status')}")

    info = render("GET", f"/postgres/{db_id}/connection-info")
    if info.status_code != 200:
        log("Could not read Postgres connection info.")
        sys.exit(6)
    payload = info.json()
    connection = payload.get("internalConnectionString") or payload.get("externalConnectionString")
    if not connection:
        log(f"No connection string in Render response: {list(payload.keys())}")
        sys.exit(6)
    if connection.startswith("postgres://"):
        connection = "postgresql://" + connection[len("postgres://"):]
    return db_id, connection


def read_env_vars(service_id: str):
    response = render("GET", f"/services/{service_id}/env-vars")
    values = {}
    if response.status_code != 200:
        return values
    data = response.json()
    if isinstance(data, dict):
        data = data.get("envVars") or data.get("items") or []
    for item in data or []:
        if not isinstance(item, dict):
            continue
        entry = item.get("envVar", item)
        key = entry.get("key")
        value = entry.get("value")
        if key and value is not None:
            values[key] = value
    return values


def build_env(database_url: str, url: str, existing: dict):
    secret_key = existing.get("SECRET_KEY") or secrets.token_hex(32)
    admin_token = existing.get("ADMIN_TOKEN") or secrets.token_urlsafe(24)
    env = {
        "DATABASE_URL": database_url,
        "SECRET_KEY": secret_key,
        "ADMIN_TOKEN": admin_token,
        "SESSION_COOKIE_SECURE": "true",
        "AUTO_CREATE_DB": "false",
        "AUTO_SEED_DEMO": "true",
        "COINGECKO_PLAN": COINGECKO_PLAN,
        "COINGECKO_MIN_INTERVAL_SECONDS": "2.0",
        "SOLANA_NETWORK": "devnet",
        "SOLANA_RPC_URL": "https://api.devnet.solana.com",
        "CORS_ORIGINS": url,
        "PUBLIC_APP_URL": url,
        "WEB_CONCURRENCY": "1",
        "LOG_LEVEL": "INFO",
    }
    if COINGECKO_KEY:
        env["COINGECKO_API_KEY"] = COINGECKO_KEY
    elif existing.get("COINGECKO_API_KEY"):
        env["COINGECKO_API_KEY"] = existing["COINGECKO_API_KEY"]
    return env, admin_token


def env_list(env: dict):
    return [{"key": key, "value": value} for key, value in env.items()]


def find_service(owner_id: str):
    response = render("GET", "/services?limit=100")
    if response.status_code != 200:
        return None
    services = unwrap_list(response.json(), "service")
    return next(
        (
            item for item in services
            if item.get("name") in ("coinleague", "coinleague-longtail")
            and item.get("ownerId") == owner_id
        ),
        None,
    )


def render_service(owner_id: str, repo_url: str, branch: str, database_url: str):
    existing_service = find_service(owner_id)
    if existing_service:
        service_id = existing_service["id"]
        url = (existing_service.get("serviceDetails") or {}).get("url") or ""
        if not url:
            url = f"https://{existing_service.get('slug') or existing_service.get('name')}.onrender.com"
        url = url.rstrip("/")
        log(f"Reusing Render service {existing_service.get('name')} ({service_id}) at {url}")
        existing_env = read_env_vars(service_id)
        env, admin_token = build_env(database_url, url, existing_env)
        update = render("PUT", f"/services/{service_id}/env-vars", json=env_list(env))
        if update.status_code not in (200, 201):
            log("Could not update service environment variables.")
            sys.exit(7)
        deploy = render("POST", f"/services/{service_id}/deploys", json={})
        if deploy.status_code not in (200, 201, 202):
            log("Could not trigger a Render deploy.")
            sys.exit(7)
        return service_id, url, admin_token

    last_error = None
    for name in ("coinleague", "coinleague-longtail"):
        expected_url = f"https://{name}.onrender.com"
        env, admin_token = build_env(database_url, expected_url, {})
        body = {
            "type": "web_service",
            "name": name,
            "ownerId": owner_id,
            "repo": repo_url,
            "branch": branch,
            "autoDeploy": "yes",
            "envVars": env_list(env),
            "serviceDetails": {
                "runtime": "docker",
                "plan": "free",
                "region": "oregon",
                "healthCheckPath": "/api/health",
                "envSpecificDetails": {
                    "dockerfilePath": "./Dockerfile",
                    "dockerContext": ".",
                },
            },
        }
        log(f"Creating Render web service {name} from {repo_url} ...")
        created = render("POST", "/services", json=body)
        if created.status_code in (200, 201):
            payload = created.json()
            service = payload.get("service", payload)
            service_id = service["id"]
            url = ((service.get("serviceDetails") or {}).get("url") or expected_url).rstrip("/")
            if url != expected_url:
                env, admin_token = build_env(database_url, url, {})
                render("PUT", f"/services/{service_id}/env-vars", json=env_list(env))
                render("POST", f"/services/{service_id}/deploys", json={})
            log(f"Created service {service.get('name')} ({service_id}) at {url}")
            return service_id, url, admin_token
        last_error = created.text[:700]
        if created.status_code == 409:
            continue
        break
    log(f"Could not create the Render service: {last_error}")
    sys.exit(7)


def latest_deploy(service_id: str):
    response = render("GET", f"/services/{service_id}/deploys?limit=3")
    if response.status_code != 200:
        return None
    deploys = unwrap_list(response.json(), "deploy")
    return deploys[0] if deploys else None


def wait_for_deploy(service_id: str, url: str, max_seconds: int = 300):
    deadline = time.time() + max_seconds
    last_status = None
    while time.time() < deadline:
        deploy = latest_deploy(service_id)
        if deploy:
            status = deploy.get("status")
            if status != last_status:
                log(f"  Deploy status: {status}")
                last_status = status
            if status == "live":
                return True, deploy
            if status in ("build_failed", "update_failed", "canceled", "deactivated", "pre_deploy_failed"):
                return False, deploy
        time.sleep(10)
    return None, None


def verify_live(url: str):
    deadline = time.time() + 300
    last_error = None
    while time.time() < deadline:
        try:
            health = requests.get(url + "/api/health", timeout=60)
            if health.status_code == 200:
                demo = requests.get(url + "/api/demo/status", timeout=60)
                page = requests.get(url + "/", timeout=60)
                return {
                    "health": health.json(),
                    "demo_status": demo.status_code,
                    "demo_leagues": len(demo.json().get("leagues", [])) if demo.status_code == 200 else None,
                    "page_status": page.status_code,
                }
        except Exception as exc:  # noqa: BLE001
            last_error = str(exc)
        time.sleep(10)
    return {"error": last_error or "live check timed out"}


def main():
    login, repo_name, repo_url, clone_url = github_repo()
    branch = push_repo(clone_url, login)

    # Add discovery metadata now that the repo exists.
    gh("PATCH", f"/repos/{login}/{repo_name}", json={
        "description": "Fantasy crypto leagues with real CoinGecko prices, virtual cash and Solana Devnet receipts.",
    })
    gh("PUT", f"/repos/{login}/{repo_name}/topics", json={
        "names": ["coingecko", "solana", "fantasy-sports", "hackathon", "flask", "react"],
    })

    owner_id = render_owner()
    db_id, database_url = render_postgres(owner_id)
    service_id, url, admin_token = render_service(owner_id, repo_url, branch, database_url)

    ADMIN_TOKEN_FILE.write_text(admin_token, encoding="utf-8")
    state = {
        "repo_url": repo_url,
        "service_id": service_id,
        "database_id": db_id,
        "url": url,
        "admin_token_file": str(ADMIN_TOKEN_FILE),
        "deployed_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    STATE_FILE.write_text(json.dumps(state, indent=2), encoding="utf-8")

    log("Waiting for the Render build (first Docker build can take a few minutes) ...")
    ok, deploy = wait_for_deploy(service_id, url, max_seconds=300)
    if ok is True:
        result = verify_live(url)
        log("Deploy is live.")
        log(json.dumps(result, indent=2))
    elif ok is False:
        log(f"Deploy failed with status {deploy.get('status') if deploy else 'unknown'}. Check the Render dashboard logs.")
        sys.exit(8)
    else:
        log("Deploy is still in progress after 5 minutes; Render continues building.")
        log(f"Service: {url}")
        log(f"Dashboard: https://dashboard.render.com/web/{service_id}")

    log("Summary")
    log(f"  Repository: {repo_url}")
    log(f"  Live URL:   {url}")
    log(f"  Admin token saved to: {ADMIN_TOKEN_FILE}")
    log("  Set COINGECKO_API_KEY on the service if you want the Pro plan.")

    if url:
        gh("PATCH", f"/repos/{login}/{repo_name}", json={"homepage": url})


if __name__ == "__main__":
    main()
