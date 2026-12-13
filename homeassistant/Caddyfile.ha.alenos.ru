# Fragment for Caddy. Include into main Caddyfile or place as a site block.
ha.alenos.ru {
	encode gzip
	reverse_proxy 127.0.0.1:8123
}
