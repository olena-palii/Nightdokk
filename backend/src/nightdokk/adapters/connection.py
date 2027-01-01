import socket
import ssl

_TLS_PORT = 443
_TIMEOUT_SECONDS = 5


class TlsConnection:
    def reaches(self, host: str) -> bool:
        context = ssl.create_default_context()
        try:
            with (
                socket.create_connection((host, _TLS_PORT), _TIMEOUT_SECONDS) as plain,
                context.wrap_socket(plain, server_hostname=host),
            ):
                return True
        except OSError:
            return False
