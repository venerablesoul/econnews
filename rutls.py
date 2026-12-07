from __future__ import annotations

import hashlib
import os
import ssl
import urllib.error
import urllib.parse
import urllib.request

CERTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "certs")
HOSTS = ("moex.com", "cbr.ru")
ROOT_SHA256 = "d26d2d0231b7c39f92cc738512ba54103519e4405d68b5bd703e9788ca8ecf31"
_ctx: dict = {}


def ru_host(url):
    h = (urllib.parse.urlsplit(url).hostname or "").lower()
    return any(h == d or h.endswith("." + d) for d in HOSTS)


def _pem(name):
    with open(os.path.join(CERTS, name), encoding="ascii") as f:
        return f.read()


def root_ok():
    der = ssl.PEM_cert_to_DER_cert(_pem("russian_trusted_root_ca.pem"))
    return hashlib.sha256(der).hexdigest() == ROOT_SHA256


def context(with_sub=False):
    if with_sub not in _ctx:
        if not root_ok():
            raise ssl.SSLError("Russian Trusted Root CA file does not match its fingerprint")
        c = ssl.create_default_context()
        c.verify_flags &= ~getattr(ssl, "VERIFY_X509_STRICT", 0)
        c.load_verify_locations(cadata=_pem("russian_trusted_root_ca.pem"))
        if with_sub:
            c.load_verify_locations(cadata=_pem("russian_trusted_sub_ca.pem"))
        _ctx[with_sub] = c
    return _ctx[with_sub]


def urlopen(req, timeout=30):
    url = req.full_url if isinstance(req, urllib.request.Request) else req
    if not ru_host(url):
        return urllib.request.urlopen(req, timeout=timeout)
    try:
        return urllib.request.urlopen(req, timeout=timeout, context=context())
    except urllib.error.URLError as e:
        if not isinstance(e.reason, ssl.SSLCertVerificationError):
            raise
        return urllib.request.urlopen(req, timeout=timeout, context=context(True))
