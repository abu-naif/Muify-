"""RFC 6238 TOTP with constant-time comparisons and replay protection."""
import base64
import hashlib
import hmac
import secrets
import struct
import time

def new_secret():
    """Implement `new secret` for two-factor authentication. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip('=')

def code_at(secret, step):
    """Implement `code at` for two-factor authentication. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    key=base64.b32decode(secret+'='*((8-len(secret)%8)%8))
    digest=hmac.new(key,struct.pack('>Q',step),hashlib.sha1).digest()
    offset=digest[-1]&15
    number=struct.unpack('>I',digest[offset:offset+4])[0]&0x7fffffff
    return str(number%1000000).zfill(6)

def verify(secret, code, last_step=-1, now=None):
    """Implement `verify` for two-factor authentication. Keep its validation, database work, and returned value aligned with the surrounding Muify workflow."""
    if not isinstance(code,str) or len(code)!=6 or not code.isascii() or not code.isdigit():
        return None
    current=int((now if now is not None else time.time())//30)
    for step in (current,current-1,current+1):
        if step>last_step and hmac.compare_digest(code_at(secret,step),code):
            return step
    return None
