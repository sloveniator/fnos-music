#!/usr/bin/env python3
"""通过 SSH 动态转发（SOCKS5）执行 git push；凭据从环境变量读取，不写入仓库。

用法：
  GS_PROXY_HOST=... GS_PROXY_PORT=250 GS_PROXY_USER=... GS_PROXY_PASS=... \
    python tools/git-push-via-proxy.py origin android-native
"""
import os
import socket
import struct
import subprocess
import sys
import threading
import paramiko

HOST = os.environ['GS_PROXY_HOST']
PORT = int(os.environ.get('GS_PROXY_PORT', '250'))
USER = os.environ['GS_PROXY_USER']
PASS = os.environ['GS_PROXY_PASS']
LOCAL_PORT = int(os.environ.get('GS_LOCAL_SOCKS_PORT', '1080'))

ssh = paramiko.SSHClient()
ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
ssh.connect(HOST, port=PORT, username=USER, password=PASS, timeout=20)
transport = ssh.get_transport()


def pipe(src, dst):
    try:
        while True:
            data = src.recv(32768)
            if not data:
                break
            dst.sendall(data)
    except Exception:
        pass
    finally:
        try:
            dst.close()
        except Exception:
            pass


def serve_client(conn):
    try:
        greeting = conn.recv(262)
        if not greeting or greeting[0] != 5:
            return
        conn.sendall(b'\x05\x00')
        head = conn.recv(4)
        if len(head) < 4 or head[0] != 5 or head[1] != 1:
            return
        atyp = head[3]
        if atyp == 1:
            dest = socket.inet_ntoa(conn.recv(4))
        elif atyp == 3:
            n = conn.recv(1)[0]
            dest = conn.recv(n).decode('ascii')
        elif atyp == 4:
            dest = socket.inet_ntop(socket.AF_INET6, conn.recv(16))
        else:
            return
        port = struct.unpack('!H', conn.recv(2))[0]
        ch = transport.open_channel('direct-tcpip', (dest, port), ('127.0.0.1', 0), timeout=20)
        conn.sendall(b'\x05\x00\x00\x01\x00\x00\x00\x00\x00\x00')
        threading.Thread(target=pipe, args=(conn, ch), daemon=True).start()
        threading.Thread(target=pipe, args=(ch, conn), daemon=True).start()
    except Exception:
        try:
            conn.close()
        except Exception:
            pass


srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
srv.bind(('127.0.0.1', LOCAL_PORT))
srv.listen(32)
stop = threading.Event()


def accept_loop():
    while not stop.is_set():
        try:
            conn, _ = srv.accept()
            threading.Thread(target=serve_client, args=(conn,), daemon=True).start()
        except OSError:
            break


threading.Thread(target=accept_loop, daemon=True).start()
args = ['git', '-c', f'http.proxy=socks5h://127.0.0.1:{LOCAL_PORT}', 'push'] + sys.argv[1:]
print('PUSH_CMD=' + ' '.join(['git', 'push'] + sys.argv[1:]), flush=True)
rc = subprocess.run(args).returncode
stop.set()
srv.close()
ssh.close()
sys.exit(rc)
