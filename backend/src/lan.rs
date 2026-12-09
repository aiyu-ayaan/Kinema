//! A browser on the household's Wi-Fi that opened the server through its public address (a tunnel or a
//! reverse proxy) sends every poster and segment out to the internet and back. With `[network] lan_url` set
//! (a name with a publicly trusted certificate that resolves to the LAN IP), the web app keeps the page on the
//! public URL and loads media from the LAN name instead (`apps/web/src/lib/mediaRoute.ts`).
//!
//! The server only tells it to try when the client looks like it is on the same network: the server learns its
//! public address by calling its own `public_url` (no outside service), and a client with the same address
//! (IPv6: the same /64) gets the LAN name. This keeps browsers away from home from probing a private address
//! (and from Chrome's Local Network Access prompt). It is a hint, never an authorization: neighbours behind one
//! carrier-grade NAT match too, and for them the probe fails. Nothing here feeds `net::is_lan`, LAN unlock or
//! the device rules; LAN-name requests carry the same session token as any other.

use crate::auth::AuthUser;
use crate::net::{ClientAddr, ClientOrigin, is_lan};
use crate::state::AppState;
use axum::extract::State;
use axum::http::{HeaderName, HeaderValue, Method, header, request::Parts};
use axum::routing::get;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tracing::{info, warn};

const RELEARN: Duration = Duration::from_secs(30 * 60);

#[derive(Clone, Default)]
pub struct LanHint {
    /// The server's own public addresses (IPv4 and IPv6), as its public URL sees them.
    public: Arc<Mutex<Vec<IpAddr>>>,
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/net/ip", get(ip))
        .route("/net/local", get(local))
}

/// Same network: the same public IPv4 address, or the same IPv6 /64 (a home gets a whole prefix).
pub fn same_network(client: IpAddr, public: &[IpAddr]) -> bool {
    let client = canonical(client);
    !is_lan(client)
        && public.iter().any(|p| match (canonical(*p), client) {
            (IpAddr::V4(a), IpAddr::V4(b)) => a == b,
            (IpAddr::V6(a), IpAddr::V6(b)) => a.segments()[..4] == b.segments()[..4],
            _ => false,
        })
}

fn canonical(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(ip, IpAddr::V4),
        v4 => v4,
    }
}

/// `scheme://host[:port]` of a URL, as a browser sends it in `Origin`.
fn origin_of(url: &str) -> Option<String> {
    let (scheme, rest) = url.split_once("://")?;
    let host = rest.split('/').next()?;
    (!host.is_empty()).then(|| format!("{scheme}://{host}"))
}

/// The page on the public URL calls the LAN name cross-origin: only that origin is allowed, with the session
/// token in `Authorization` (no cookies). `Access-Control-Allow-Private-Network` answers Chrome's preflight for
/// a public page reaching a private address.
pub fn cors(state: AppState) -> CorsLayer {
    CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(
            move |origin: &HeaderValue, _: &Parts| {
                let public = state.settings().public_url;
                state.config.network.lan_url.is_some()
                    && origin_of(&public).is_some_and(|o| origin.as_bytes() == o.as_bytes())
            },
        ))
        .allow_methods([Method::GET, Method::HEAD])
        .allow_headers([header::AUTHORIZATION, header::RANGE])
        .expose_headers([
            header::CONTENT_RANGE,
            header::CONTENT_LENGTH,
            header::ACCEPT_RANGES,
            HeaderName::from_static("retry-after"),
        ])
        .allow_private_network(true)
        .max_age(Duration::from_secs(600))
}

#[derive(Serialize, Deserialize)]
struct Ip {
    ip: Option<String>,
}

/// Public: the caller's address as this server trusts it. The server calls it through its own public URL.
async fn ip(ClientAddr(addr): ClientAddr) -> Json<Ip> {
    Json(Ip {
        ip: addr.map(|a| a.to_string()),
    })
}

#[derive(Serialize)]
struct Local {
    /// `[network] lan_url` when this client looks like it is on the server's network; else null.
    lan_url: Option<String>,
}

async fn local(
    State(state): State<AppState>,
    _: AuthUser,
    origin: ClientOrigin,
    ClientAddr(addr): ClientAddr,
) -> Json<Local> {
    let near = !origin.lan
        && addr.is_some_and(|a| {
            state
                .lan_hint
                .public
                .lock()
                .is_ok_and(|p| same_network(a, &p))
        });
    Json(Local {
        lan_url: near
            .then(|| state.config.network.lan_url.clone())
            .flatten()
            .map(|u| u.trim_end_matches('/').to_string()),
    })
}

/// Learns the server's public addresses by calling its own public URL over IPv4 and over IPv6, now and every
/// 30 minutes (the public URL can change in Settings; a home address changes now and then).
pub async fn learn(state: AppState) {
    if state.config.network.lan_url.is_none() {
        return;
    }
    loop {
        let base = state.settings().public_url;
        let mut found = Vec::new();
        if !base.is_empty() {
            for local in [
                IpAddr::V4(Ipv4Addr::UNSPECIFIED),
                IpAddr::V6(Ipv6Addr::UNSPECIFIED),
            ] {
                if let Some(ip) = ask(&base, local).await {
                    found.push(ip);
                }
            }
            if found.is_empty() {
                warn!(
                    "LAN media route off: {base}/api/net/ip did not report a public address. \
                     Is the proxy in [network] trusted_proxies?"
                );
            } else {
                info!("LAN media route: home clients share public address {found:?}");
            }
        }
        if let Ok(mut p) = state.lan_hint.public.lock() {
            *p = found;
        }
        tokio::time::sleep(RELEARN).await;
    }
}

async fn ask(base: &str, local: IpAddr) -> Option<IpAddr> {
    let client = reqwest::Client::builder()
        .local_address(local)
        .timeout(Duration::from_secs(10))
        .build()
        .ok()?;
    let r: Ip = client
        .get(format!("{base}/api/net/ip"))
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    // A LAN address means the request never left the house (hairpin NAT, split DNS): nothing to compare.
    r.ip?.parse().ok().filter(|ip| !is_lan(*ip))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ip(s: &str) -> IpAddr {
        s.parse().unwrap()
    }

    #[test]
    fn same_public_address_or_prefix() {
        let public = [ip("203.0.113.7"), ip("2001:db8:1:2::10")];
        assert!(same_network(ip("203.0.113.7"), &public));
        assert!(same_network(ip("::ffff:203.0.113.7"), &public));
        assert!(
            same_network(ip("2001:db8:1:2:aaaa::1"), &public),
            "same /64"
        );
        assert!(!same_network(ip("2001:db8:1:3::1"), &public), "other /64");
        assert!(!same_network(ip("203.0.113.8"), &public));
        assert!(
            !same_network(ip("192.168.1.5"), &public),
            "LAN needs no hint"
        );
        assert!(!same_network(ip("203.0.113.7"), &[]));
    }

    #[test]
    fn origin_is_scheme_and_host() {
        assert_eq!(
            origin_of("https://media.example.com/"),
            Some("https://media.example.com".into())
        );
        assert_eq!(origin_of("http://h:3902/x"), Some("http://h:3902".into()));
        assert_eq!(origin_of(""), None);
    }
}
