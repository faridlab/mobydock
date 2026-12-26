# Alerts

For several stacks of one machine, [`orcargo serve`](serve.md) runs the alerts of all of them in one program, and
[`orcargo service install`](serve.md#start-it-with-the-machine) starts it with the machine.

`orcargo watch` tells you when a service stops, is unhealthy or keeps restarting; when the application, the disk, the
backup or the last update is not good; and when a certificate ends within two weeks. One message when a problem starts,
one when it is over.

1. In Telegram, ask [@BotFather](https://t.me/BotFather) for a new bot. Write to that bot once, or add it to a group.
2. Open `https://api.telegram.org/bot<token>/getUpdates`; the number after `"chat":{"id":` is the chat.
3. Put both in the env file, and their names in `orcargo.yaml`:

```yaml
    watch:
      every: 1m                      # this is the default; at least 10s
      telegram:
        token_setting: ALERT_BOT_TOKEN
        chat_setting: ALERT_CHAT_ID
    health:
      url: https://shop.example.com/up
      certificate:                   # only when `url` is not the public address
        address_setting: APP_URL     # a name in the env file
```

4. `orcargo watch --env production --test` sends a test message.
5. Let the server keep it running, for example with `/etc/systemd/system/orcargo.service`:

```ini
[Unit]
Description=Orcargo watches the shop
Wants=network-online.target
After=network-online.target docker.service

[Service]
WorkingDirectory=/srv/shop
ExecStart=/usr/local/bin/orcargo watch --env production
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

`systemctl enable --now orcargo` starts it, `journalctl -u orcargo` shows what it sent. A change in `orcargo.yaml`, or
of the bot or chat, needs `systemctl restart orcargo`. With another scheduler, start `orcargo watch --once` every minute.

- **A problem counts when two looks in a row see it,** so an alert takes one to two minutes, and a bad moment is no alert.
- **It is silent during `orcargo update` and `rollback`.** An update that ended badly is a problem of its own.
- **What cannot be checked is no news:** a problem stays open until it is seen to be over, or its setting is taken away.
- **When Telegram cannot be reached, messages wait** and arrive later with their time.
- **A good backup or certificate is looked at again after 15 minutes,** not every minute.
- **A server cannot report its own death.** Let something on another machine look at your address too.
- Telegram receives the names of your stack and services, and the short messages `orcargo status` shows.
