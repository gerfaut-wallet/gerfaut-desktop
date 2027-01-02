# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- In the UTXOs table, the column named after the recovery path now sorts, like Amount and Age. The first click puts the coins nearest to opening first, the ones already unlocked at the top.

### Changed

- On a wallet with thousands of transactions, the Transactions and UTXOs pages open at once and no longer hold up the app after each sync. Gerfaut now draws only the rows around the ones you see. Nothing else changes: the scroll, the keyboard and the search of the page (Ctrl+F on Windows) still reach every row.
- On Linux under X11, Gerfaut opens about half a second sooner, and its window no longer stays black before the page is there.

## [0.2.0] - 2027-01-01

### Added

- When a new version is out, a window opens on the Overview with what is new in it, in one to five lines, and a "Download" button. It opens once for each version, when you unlock Gerfaut or come back to it, never over a page where you are doing something else. It takes the place of the strip above the page. The lines are signed with the key of the releases: if the signature is missing or wrong, the window gives the version number alone. "Verify your download", under them, opens the page that says how to check the file.
- "Notify me about new versions", in Settings › About. When a new version is found while Gerfaut is behind other windows, a system notification says so, once for each version. It is on by default and sends nothing more than the update check. Nothing arrives while Gerfaut is closed or locked.
- "Include release candidates", in Settings › About, also offers the test versions published before a release. They can have bugs, and Gerfaut names them as release candidates wherever it offers one. It is off by default. The request sent to gerfaut-wallet.com is the same whether it is on or off.
- Gerfaut can tell you when a timelock gets near, for instance before a recovery path opens. In Settings › Notifications, the "Timelock alerts" card offers a notification, a line under the wallet in the list, such as "Recovery opens in about 7 days", and the wallet moved to the top of the list while the alert lasts. All three are off by default. Near means under thirty days until you pick another number of days or blocks, and the Policy page and the UTXO list turn amber under the same threshold, then orange when the end is very near. The line in the list wears the same colour. You choose which paths count, the reminders before a path opens, and whether a wallet has settings of its own or stays out of the alerts. A wallet's Policy page shows its alert, and you can mute it there. An alert read from a sync more than two days old says when the wallet last synced.
- The timelocks are read after each sync and every hour while Gerfaut is open, minimised or locked. Behind the lock, a notification names neither the wallet nor the path. When these notifications are on and live watch is off, or has no server to follow your wallets on, Gerfaut also syncs each wallet with a timelock whose last sync is over twelve hours old, so that an app left minimised does not go quiet.
- A backup that includes the node settings carries the timelock alerts too, and the preview of a restore says what they would become. A wallet that has alerts of its own, or none, keeps them through any backup, and the preview says so under its name. Whether a device notifies stays that device's own choice.
- "Unused addresses only", a switch at the top of the Receive page, hides the addresses a transaction has already reached, in the External and Change cards. It is off by default. Turned on, it stays on for every wallet, even after you close and reopen Gerfaut. A card left with nothing to show says that every address in it has been used.
- On a wallet with a recovery path, the UTXOs table has a column named after the path that the Overview's policy row speaks of, often "Recovery", saying where each coin stands on it: "In 142 days", "Unlocked", "Locked" before the first sync, or, for a coin not in a block yet, the whole wait, such as "After 1 year". A relative timelock counts from each coin's confirmation, so each coin has its own delay, and the policy row gives the nearest one. Once the wait is near, under thirty days unless you change it in the timelock alerts, the words turn amber, then orange for the last days, and green once the coin is unlocked.
- Before a restore, the preview says up to which index each wallet's receive addresses will count as handed out, including a wallet you already watch that the restore moves forward. The message at the end names it too, such as "Travel moved up to index 9". A restore already moved those wallets, without saying so.
- The preview of a restore says when you already watch a wallet with the same name, and which ones come back with "Always watch live first" on.
- In the preview of a backup's node settings, a server is marked "without Tor" when its network goes through Tor today and would stop, and "own node" when the backup marks it as yours. A line under the list says what each one changes.
- In Settings › Network, choosing a public server by name while "Through Tor" is on says "This server is reached without Tor. Only Automatic goes through it."
- Gerfaut marks an address "Reused" once at least two transactions have paid it, change addresses included. The mark shows on the Receive page, in the UTXOs table, and next to your own addresses in a transaction. The Receive page says how many there are and what it changes: anyone who knows such an address can link its payments together, and your bitcoin is not at risk. "Show them" lists only those. A payment still in the mempool counts, and one that was replaced does not. A wallet with a single address has no mark, only a line with the number of transactions that paid it. Everything is worked out on your device, without any new request to a server.
- Before a broadcast, Gerfaut warns in red when an OP_RETURN output carries sats, since nobody can ever spend them again.

### Changed

- The button that gets a new version, in Settings › About, now downloads the file for your computer in your browser: the `.exe`, the file for macOS, or on Linux the AppImage, the `.deb` or the `.rpm`, whichever you installed. When Gerfaut cannot tell which one you need, the button opens the download page as before. The files come from gerfaut-wallet.com, and GitHub keeps the same ones.
- In Settings › Notifications, the "Live watch" line says how to start it while "New transactions" is off. It only read "Off".
- The price no longer comes from CoinGecko, and "Powered by CoinGecko" is gone from every screen. It comes from mempool.space, then from mempool.emzy.de if mempool.space does not answer or if its price is more than 2 hours old, each at its `.onion` address through Tor. For the 23 currencies they do not quote, such as the Indian rupee, Gerfaut converts the price in US dollars at the daily rate from Frankfurter. There is no source to choose anymore in Settings › General, where one line names them. Your currency and your other settings stay as they were.
- The Overview puts the balance and its curve in one panel, with the balance as the largest figure of the page. A strip under the curve gives the number of UTXOs, the number of transactions and the policy, and each one opens its page. When a sync fails, the panel says that the balance is the last known one, and the reason stays in sight at the bottom of the page.
- Transactions are grouped by month. The name of the month stays at the top while you scroll, next to a scale of its days, with a mark above the line for a day that received and below it for a day that spent. Each row also shows the start and the end of its transaction ID.
- The Receive page writes the address in groups of four characters, so you can compare it with your signing device one group at a time. A click selects the whole address, and the copy has no spaces. The enlarged QR code has a wider white margin, which some scanners need to read it.
- On the Policy page, a coloured bar shows how much of the wait before a path opens is over, with "Soon" once the end is under the limit of the timelock alerts, 30 days unless you change it, then "Very soon" for the last stretch, 7 days or your longest reminder up to a week. The bar goes from blue to amber, then orange, and turns green once every coin is unlocked. Near the end, if the wait can still be restarted, it says how: sweep your coins to an address of this wallet. An estimated date reads "Unlocks around Aug 15, 2027", without a time. A path that waits for a fixed date or block has the words and the date, without a bar. On the Export page, a ruler shows which part of the wallet's history the dates you pick cover.
- Before a broadcast, the preview writes each address outside your wallets in full, in groups of four characters, so you can compare all of it with your signing device. It used to cut the middle out. A click still copies the address, without spaces.
- In "Add a wallet" and on the Broadcast page, the text field, "Import a file" and "Scan a QR code" share one frame.
- Before you add a first wallet, the opening page lists what Gerfaut can watch: a descriptor, an extended public key or an address. While a wallet syncs for the first time, its pages say that its history is being read and that the first time takes the longest.
- The sidebar is lighter. The total of all your wallets stands in the card of the wallet on screen, with its value in your currency, and is not shown when there is only one wallet. At the bottom, one line says how Tor and the last sync stand, above 4 icons: "Sync all", "Hide amounts", "Lock" and "Settings". Each icon gives its name in a tooltip, under the pointer or from the keyboard. Collapsed, the sidebar writes no amount at all: the total is in the tooltip of the wallet and at the top of the list it opens.
- In a low window, the sidebar draws closer, so that "Hide amounts" stays in sight down to the smallest size the window takes. It used to fall below the edge.
- When Tor is required and cannot be reached, Settings › Network says what follows from it: "No sync, broadcast, price or update check goes out without Tor."
- A backup whose wallets are all watched already can still bring their receive addresses up to where the other device went, with "Update receive addresses". No wallet is added twice, and nothing else about them changes. When there is nothing to update, the screen says so instead of showing a button that cannot be pressed.
- "Report a problem" in Settings › About now opens gerfaut-wallet.com/issues/desktop, which leads to the issues of this repository.
- Picking something that is not a file as a backup, such as a pipe or a device, now says so. It used to be called a file far too large.
- The built-in Tor is arti 0.49, which brings SQLite 3.54.
- Through Tor, live watch, syncs, broadcasts, the price and the update check each use a circuit of their own, and every broadcast takes a new one. Before, the price and the update check could leave Tor by the same relay, which then saw both. All your wallets still sync over the same circuit. With your own Tor, this works as long as it separates connections by SOCKS username and password, which Tor does by default.
- When one wallet cannot be read, "All wallets" still shows the total of the others and counts that one among the wallets not synced yet.
- Over Electrum, a first sync on mainnet downloads much less. Proving an old transaction now takes 63 block headers at most, where it could take 2,016. A wallet with transactions in 149 old blocks reads 0.64 MB of headers instead of 12 MB.
- When all your wallets sync with the same Electrum server, they share one connection instead of opening one each. The more wallets you have, the more time this saves, especially through Tor. The server can then tell that these wallets belong to one person, which it could already guess from connections that followed one another.
- In Settings › About, the update check has a card of its own, "Updates".

### Fixed

- While amounts are hidden, the Broadcast page no longer gives any in its cautions, nor in the answer of a server that refuses a transaction. The list of UTXOs starts with the latest coin instead of the biggest. On Linux, hiding the amounts also closes the notifications that give one, among those posted since Gerfaut was opened.
- Over Electrum, a watched address that showed a spend as a payment received for its change, read that way by an earlier version, is corrected at the next sync.
- On a very active watched address, an older transaction you had loaded could leave the list at the next sync, with the list still shown as complete. It stays now, and when a server cannot prove one, "Load older transactions" reads it again. The balance was right all along.
- On a wallet that watches a single address, the list of transactions could skip some of them, without "Load older transactions" to bring them back, when more than a thousand had been confirmed since the last sync. The list now stops where the sync did, and "Load older transactions" reads the rest. A wallet that already has such a gap shows its whole history again once you remove it and add it back.
- Through Tor, the price and its history for the chart now come from the `.onion` addresses of the price sources. The site of mempool.space left most Tor exit relays without an answer, so the price often stayed missing. Without Tor, nothing changes.
- The "Bitcoin price" card of the Overview shows the same price as your amounts. It used to show the end of the price history, which could be an hour old, and nothing at all when the history did not come.
- When a Tor circuit fails, or stays silent for 15 seconds, the built-in Tor tries once more on another one, whatever the server. Before, it only did so for a `.onion` server, after 30 seconds of silence, and one bad relay was enough for the price or the update check to fail.
- Over Electrum, a server still catching up with the blockchain could be refused as if it had given a false proof. The old payments it cannot prove yet now stay unconfirmed until it has the blocks.
- Over Electrum, a watched address with a long history could fail to sync on a slow connection, because the server had to send its whole answer before a time limit. That limit now starts again each time a part of the answer arrives, and only the time limit of the whole sync remains.
- When either of two timelocks is enough to open a path, the sentence at the top of the Policy page says "or", where it used to ask for both, even with the path already open. The policy row of the Overview and the ruler no longer give a wait that the other timelock can cut short.
- When a server went silent in the middle of a broadcast, the Broadcast page said that the network had refused the transaction, although it may have been sent. It now says so, and tells you to sync before you pay again. Broadcasting the same transaction again is safe. When no server could be reached, it says that the transaction was not sent.
- In the preview of a transaction, in a window around 1,024 pixels wide, the copy icon of an address no longer sticks out of its gray background, nor sits under a large amount. The amount goes under the address when both do not fit on one line.
- Once a transaction is sent, its card on the Broadcast page no longer keeps the "Ready to broadcast" mark.
- On the Policy page, a timelock set to a date, or counted in time, now opens once a block has passed it. It used to follow the clock of your computer, which can be ahead of the blockchain. The note under the paths says so, and that the network can take an hour or two more to accept a spend. Between two syncs, the time left on a timelock counted in blocks goes down too.
- In Settings › Network, "SOCKS address" refuses an `.onion` address, a Bitcoin address or an extended public key pasted there by mistake. Your system's DNS server used to be asked for that name.
- When Gerfaut could not write "Hide amounts" to the disk, the amounts were hidden, then came back at the next start without a word. A note now says so on every page, with "Try again".
- Leaving the Broadcast page while a transaction is being sent no longer loses the answer. The page shows where the send stands when you come back, and a failure is said at the top of any other page.
- In Settings › Network, the reason why a "SOCKS address" is refused now shows in red right under the field, and goes away as soon as you change the address. It was in gray at the bottom of the card.
- In a restore, a second file picked while the first one was opening could be restored under the list of the first. The buttons now wait, and an answer that comes after you have closed the window is dropped.
- Before a wallet's first sync, the Receive page no longer calls an address unused. It says that the address may already have been used, and to sync before you share it.
- On a very active watched address, switching servers could make an older transaction leave the list when a sync stopped in the middle of a block, because two servers do not always list a block in the same order. "Load older transactions" now reads that block again from its start. The balance was right all along.
- On mainnet, a wrong block height given by one server could make Gerfaut refuse the others until it was started again. The height is now read again in the block itself.
- A restore no longer brings back an address that no key can spend from, which adding a wallet already refuses. The preview names it and says why, and the other wallets are restored.
- After a restore that moves a wallet's receive addresses forward, payments received long ago on those addresses are no longer announced as new.
- Over Electrum, a large transaction could fail to go out on a slow connection, because all of it had to be sent within 20 seconds. That limit now starts again each time the server takes a part of it.
- A wallet name no longer keeps invisible characters that change the order in which it is read, nor line breaks.
- When two wallets hold the same coin and only one of them has seen it spent in a block, "All wallets" no longer counts it.
- A transaction replaced by one that pays a higher fee no longer counts in "All wallets" beside its replacement, when only one of your wallets has seen the replacement. A payment from one of your wallets to another counts for both as soon as one of them has seen it.
- When two of your wallets hold the same coin, the preview of a transaction takes its amount and state from the wallet that knows more about it. A watched address could replace the amount your own wallet had proven with the one a server gave. Change is marked as change whatever the order of your wallets.
- In the preview of a transaction, the caution about an output too small for most nodes now goes by the type of its address: under 294 sats for P2WPKH, 330 for P2WSH and P2TR, and 546 for P2PKH. It used to show for every output under 546 sats.
- On a watched address, a coin whose amount was already read keeps it when the server refuses to give the transaction that funded it.
- Live watch could go quiet on a server that runs mempool, such as mempool.space, when your list of addresses changed while the server was refusing the previous one. It now follows the new list right away.
- On such a server, Live watch no longer drops a working connection when looking up your transactions takes long. All your wallets used to sync again each time.
- The details of an old mining reward could name the wrong block, such as block 486,604,799 for a transaction from 2012. The height now shows only when it is the one of its block.
- In Settings › Network, a Bitcoin address or an extended public key typed as a server and followed by a port is refused for what it is. The message used to repeat it as a wrong host name.
- When the connection drops between the preview and the confirmation, the Broadcast page says at once that the transaction could not be sent. It used to stay on "Broadcasting…", then send the transaction on its own when the network came back, even if you had left the page. In the same way, setting a lock, renaming or removing a wallet and choosing a server no longer wait for the network.
- Offline, a wallet you had not opened yet shows what Gerfaut holds of it, where it used to stay on "Loading wallet…".
- "Hide amounts" stays on when you unlock Gerfaut offline. The first unlock after a start could show the amounts until Gerfaut was closed.
- Pressing Enter twice on the name of a new wallet adds it once. The next "Add a wallet" used to open on "already watched".
- Closing "Export a backup" while it is being created drops that backup for good. Opened again quickly, the window could offer it, sealed with the previous password.
- Gerfaut forgets the password of a backup when you close "Restore a backup", and the PIN or password of the app lock when you close its dialog. They used to stay in memory for a few minutes, or until you left the page.
- Gerfaut keeps nothing of a private key or seed pasted in Broadcast by mistake. It was refused, but stayed in memory until you left the page, and a few minutes after.
- Gerfaut keeps nothing of a private key or seed typed as a server or as the "SOCKS address" in Settings › Network, nor of one pasted in "Add a wallet" once you close the window. It was refused, but stayed in memory, and a server came back in its field when you opened the page again. A private key with a typo, or in hexadecimal, used to pass for the name of a server and be saved. It is now refused too.
- The preview of a backup's node settings says when "Automatic" stands for several public servers, tried in turn, and when they are reached through Tor.
- When a descriptor counts the same key twice, the Policy page and the Overview say which key is counted twice. When the threshold leaves a choice, the policy row only says how many keys there are.
- When the PIN or the password could not be checked, the lock screen empties the field, as after a wrong one.
- In Settings › Network, "This is my node" turns off when you type or scan the address of another server, and comes back with the address you set it for.
- When you spend several times in a row from another device, the next sync reads all of these transactions at once.
- A coin you spent leaves the balance at the next sync even when more than 50 unconfirmed transactions wait on its address, and a watched address lists the spend.
- On a watched address, a spend shows what it sends, even when an Esplora server leaves out the value of its coins.
- On a watched address, a sync fails when the server is behind what the wallet already holds, and the wallet stays as it was.
- On a watched address, "Load older transactions" stays there until the list holds every confirmed transaction the server counts.
- When one transaction replaces several pending payments and pays for only some of them, Gerfaut says that each of the others is no longer coming.
- When a restore fails after you closed its window, a message says that the backup was not restored.
- One block before a path opens, the Policy page no longer says that 100% of the wait is over. It stops at 99% until the path is open.
- On a path that mixes a delay and a fixed date, the Policy page measures the wait that decides when the next coin opens. It could give the share of another one.
- On Windows, clicking a notification from Gerfaut brings its window back, even from the notification center, as long as Gerfaut has not been closed since. It used to close the notification and do nothing else.
- On Windows, hiding the amounts takes every notification that gives one out of the notification center, and removing a wallet takes out its own. One from before Gerfaut was last opened goes too, unless the wallet has changed name since or shares it with another. They used to stay there with the amount and the name of the wallet.
- Gerfaut opens at a size that fits when the screen has less room than its usual 1,280 × 800, as on many laptops. The bottom of the window used to open under the taskbar.

### Security

- Turning Tor on, or choosing another server, stops a sync under way at once and starts it again on the new route. The preview of a transaction does the same. A broadcast waits for the server it is talking to, which may already have the transaction, then tries no other server on the old route. They used to finish on the old one.
- The price, the update check and the test of a server also stop when Tor is turned on, turned off or reached another way, and start again on the new route.
- Before a broadcast, a coin already spent in a block only holds the transaction back once that block is proven. Without the proof, the caution gives it as the word of the server, and you can still broadcast. That word used to be enough.
- On mainnet, when a server replaces a block your wallet already holds, below its latest blocks, it must now prove the height of the new block too.
- Copying a private value no longer falls back to the ordinary clipboard once the app has locked.
- A start that fails prints the kind of error to the terminal, never a path or a message from the vault.
- When a server answers without TLS, or without HTTPS, the test under Save backend first says that, if encryption worked there before, something may be answering in the server's place: keep it on and try another network. Turning it off comes last. For a .onion address, which Tor already encrypts, the advice is unchanged.
- On Linux, the library Gerfaut uses to reach the credential store and to show notifications is zbus 5.19.3, with its security fixes.

## [0.1.1] - 2026-12-06

### Added

- "Copy diagnostics" in Settings › About shows a short text to paste into a bug report: the app and core versions, the system, the language, the network, the kind of server, where Tor stands, the script type and sync state of each wallet, and the codes of the last errors. It names no wallet, key, address, amount or server, and you read all of it before you copy it. Nothing is sent and nothing is written to disk. The button stays after the beta, next to "Report a problem" while there is one.
- The sidebar shows what all the wallets of the network hold together, under "All wallets", in the chosen unit with its fiat value when that is on. A coin that two wallets watch counts once. It is hidden with the amounts, shows a dash until a wallet has synced, and says how many wallets have not synced yet.
- A Tor row at the foot of the sidebar says whether connections go through Tor right now: "Tor on", "Connecting to Tor…" with its progress, "Tor failed" with the reason, "Tor not started", or "Tor off" when the server is reached directly. It reads what the connection does, not the setting, and opens the Tor settings.
- In "Add a wallet", a line under "Import a file" says which files it reads: a descriptor, extended public key or address in a .txt or .desc file, a wallet export in .json, or a BSMS record in .bsms.
- On the Broadcast page, a line under "Import a file" says which files it reads: a PSBT in .psbt, a signed transaction in .txn or .tx, or either one as text in .txt or .hex.
- With an app lock set, Gerfaut locks again once you have been away: 5 minutes after your last key, click or scroll in its window, whether the window is in front or not. It used to stay unlocked until you closed it. "Lock when away" in Settings › Security sets the delay to Immediately, 1 min, 5 min or 15 min. Immediately also locks as soon as you switch windows. A file dialog that Gerfaut opens, or the QR scanner while its camera is on, does not count as time away.
- A wallet can wear the shape of a signing device: the icon picker in Settings › Wallets has a Devices section with 25 drawings, from sticks and small screens to cards, keypads and self-built boards, beside the seven symbols. The picker is now a grid of eight, and the arrow keys move through it by row and column.
- While its window is open and unlocked, Gerfaut syncs your wallets again every 10 minutes. It used to sync once at startup, then only when Live heard a transaction. A sync that fails is tried again 10 minutes later.
- The sidebar says when your wallets last synced, under "Sync all", on every page, such as "Synced 2 min ago". With several wallets, it dates the one synced longest ago. After a failed sync it reads "Sync failed" above the date of the last sync. With the sidebar folded, the date is in the tooltip of the sync button.
- A Privacy policy button in Settings › About opens the policy on gerfaut-wallet.com, which lists every request Gerfaut sends and who receives it.
- When you save a backend in Settings › Network, Gerfaut tests the connection and says what it found under Save backend. A server that answers shows its block height and software. One that does not gets the reason and what to change, such as a port that expects TLS or a server on another network. When the server is one of the public ones Gerfaut offers, the advice is what you can do when you do not run the server: check your internet connection, try another network, or choose another public server. "Test again" runs the test once more. It replaces the note that said the certificate of a server that did not answer was unchecked. While a test runs, "Cancel" stops it. The backend stays saved, untested. Editing the form during a test stops it too.
- A wallet name too long for the sidebar shows in full in a tooltip, on the wallet button and in the wallet menu, when you point at it or reach it with the keyboard.
- When you type your own Electrum server in Settings › Network, "Use TLS" follows the address, as it already did for a scanned one, until you set it yourself. It turns off on a port that usually runs without TLS, such as 50001, and for an onion address on any port but a TLS one such as 50002, since Tor already encrypts the connection. A line under the form says when and why.
- The Receive page still opens on the first address no transaction has reached, in a block or in the mempool. If that address may have been shown before, because Gerfaut showed it from any button of the page, even before a restart, or because an address after it received a payment, a note under it says so, and New address goes to the first address Gerfaut has never shown. Every address the page shows counts as shown, including one reached with Next address, and a sync watches it.
- A backup now remembers how far each wallet handed out receive addresses. Once restored, on this computer or another device, "New address" never offers one the other side already gave. A wallet you already watch moves up to it too, never back. A backup from an earlier version restores as before, from the first address.
- Before a restore applies the node settings of a backup, it lists the gap limit they set, and marks "in the clear" a server that would be reached without TLS.
- "Through Tor" in Settings › Network, under the Automatic public server, reaches the same public servers at their .onion addresses: syncs, Live watch, the price and the update check go through Tor, and nothing goes out while Tor is out of reach. It is off by default, Save backend stores it, and choosing a named server leaves it out. A network with no public .onion server refuses it, and says so under Save backend.

### Changed

- The Transactions and UTXOs pages read as tables. The state of each row opens it in its own column, so the clocks, confirmation pies and checks line up from one row to the next, under a column header that stays at the top while you scroll. The fiat value sits on the same line as the amount. On Transactions, the arrow keys move from one row to the next and Enter opens it. On UTXOs, each coin takes one line instead of two, so about a third more coins fit on screen. The address and outpoint show their copy button when you point at the row or reach it with the keyboard, Amount and Age sort the table (Amount only while amounts are shown), and Age reads "In mempool", then the number of blocks since the coin was mined.
- The Tor card in Settings › Network says whether your connections go through Tor right now, in the words of the sidebar's Tor row, such as "Connections go through the built-in Tor." or "Your server is reached directly, without Tor." Both read it again as soon as you save a backend or switch network: with "Through Tor" turned off, the card and the row say at once that the server is reached without Tor, even while the built-in Tor still runs.
- Smoother, consistent animations across the app. Dialogs, menus, tooltips and the confirmation toast now fade out as they close, the dim behind a dialog fades with it, and a page that finishes loading fades in without shifting. A spinning icon finishes its turn before it stops. Switching themes changes every colour at once. With "Reduce motion" turned on in your system, nothing slides or turns any more, but fades remain.
- A wrong PIN or password on the lock screen is now written in red, fading in under a field with a red edge, until you type again. A button that changes its words while it works, such as "Add wallet" to "Adding…", fades from one to the other and keeps its width. A wallet you drag in Settings › Wallets lifts on a shadow instead of turning see-through.
- In Settings › Wallets, a wallet's icon is changed by clicking the icon itself, left of its name. The Icon button on the right is gone.
- The update check asks gerfaut-wallet.com for the latest version instead of the GitHub API, and "Get" opens the download page of gerfaut-wallet.com. When the check fails, Settings › About says "Could not check for updates." Version 0.1.0 still asks the old GitHub address, which no longer answers, so it never learns that a new version is out. Install this one by hand from gerfaut-wallet.com/download, once, and Gerfaut tells you about the next ones.
- Gerfaut's source code now lives at github.com/gerfaut-dev, and "Report a problem" opens its issues there.
- A sync more than 30 minutes old is written in amber behind a clock, in the sidebar, under the title of Transactions and UTXOs, and on the "Last sync" row of the Overview. With the sidebar folded, an old or failed sync puts a small amber mark on the sync icon.
- After a failed sync, the "Last sync" row of the Overview still says when the last sync went through, such as "4 min ago · Sync failed", above the reason.
- The times of the sync lines, such as "2 min ago", move on while a page stays open. They used to keep the value they were first drawn with.
- On the Policy page, the pill of a path under a relative lock keeps to the count, such as "1 of 3 coins unlocked". How long the next coin waits stays on the "Next coin" line, which reads "known after the first sync" until the wallet has synced once. Coins one block away from unlocking get a line of their own, such as "1 waiting for a block". The pill used to say all of it at once.
- Dialogs, select lists, switches and choice rows now use Radix primitives. In a select list, typing the first letters of an option jumps to it, and the list opens above its field when there is no room below. While a dialog is open, screen readers no longer reach the rest of the window.
- Help lines that repeated a label or a title are gone from Settings, Receive, Broadcast, Export and Transactions.
- Every page has the same header. The title lines up with the left edge of the cards and sits at the same height from one page to the next.
- The tables of the Receive page show each address in full when the column has room, and cut it in the middle when it does not.
- In Settings, card titles are larger, a row keeps the same height with or without a help line, and help lines wrap at a reading width. The Export page uses the same rows.
- Checkboxes and radio buttons are drawn in the colors of the app, in the light theme and in the dark one. In a high contrast mode, the system draws them.
- The Overview keeps its two columns down to the smallest window. It used to stack its cards in one column under 1024 pixels, with the balance history below the fold.
- In Settings › Wallets, the name of a wallet takes the room the row has. "Move up" and "Move down" no longer hold 88 pixels of it while they are hidden.
- A policy that could not be loaded shows the error with a "Try again" button.
- In Settings › Network, the Tor card says when a proxy on this computer is not taken for your own Tor: in Automatic, that another account runs it, or that Gerfaut cannot tell which account does, so the built-in Tor is used and System Tor overrides that; by name in System Tor, that another account runs the proxy and can see which servers Gerfaut reaches. The notes sit in a panel under their card. In Settings › Network, the backend card says when the public server you chose is no longer offered, and that Gerfaut tries the public servers in turn until you choose another.
- Under "Lock when away", the help line says that Immediately does not lock when you go to a file dialog or the QR scanner that Gerfaut opened.
- In "Add a wallet", an input that is refused is marked with an icon, as on the Broadcast page.
- A button with a label that cannot be pressed yet is drawn hollow, with a thin edge and its label in grey. Faded to half strength, its label was too pale to read.
- In the Transactions list, a transaction with 6 confirmations or more shows a small grey check in place of the green "Confirmed" pill. The pill stays for what still moves: "Pending", then the count of confirmations for the first 5.
- Under 6 confirmations, the pill shows a small pie next to the count, one sixth filled for each confirmation, in the lists and in a transaction's details. A screen reader says "3 of 6 confirmations".
- The UTXOs list counts the confirmations of each coin: "Pending" while it waits, the pill with its pie under 6, then the same grey check.
- An address, a transaction ID or a key cut in the middle is cut with one ellipsis character, "…", as everywhere else in the app, instead of three dots.
- A reason given on its own, such as why a wallet or a transaction is refused, starts with a capital letter and ends with a full stop. A server name that opens it keeps its case.
- Icons follow four sizes: 20 pixels in the interface, 16 in pills and labels, 14 for a state mark and 12 inside a pill. Icons of 13, 15 and 18 pixels are gone.
- Under "Automatic" in Settings › Network, the hint says that public servers are tried in turn, Electrum ones included, and that with Live watch on, syncs go first to the server it listens to.

### Fixed

- After a restore, a payment to an address handed out on the other device, or a little past it, shows at the first sync. A rescan reads those addresses too. Before, the payment only showed at the next sync.
- Over Electrum, a watched address now fails to sync when its server lists the transaction that paid a coin you spent, then refuses to send it. Before, the spend showed as a payment received for its change.
- Over Electrum, a server that answers out of order and refuses one request no longer fails the sync with "unexpected response". The transaction it will not prove shows as unconfirmed.
- The tip of the falcon's beak is no longer cut flat wherever the mark appears, such as the sidebar and the lock screen, at some window sizes and display scales.
- When the price source fails, amounts keep their fiat value with the last price, for up to 6 hours. Settings › General shows its age next to the rate under Price source, such as "updated 4 min ago". It used to take the fiat value off every amount at the first failed request, and show "The price source did not answer." in orange.
- The last price survives a restart: opened without network, Gerfaut shows amounts in fiat at once with the price it had, for up to 6 hours, its age under Price source. It used to show no fiat value until the price source answered.
- A single failed price request is no longer shown. After a second one in a row, a note under the price says what happened and what to do, such as "CoinGecko is not answering. Amounts use the last price until it answers. You can also switch to mempool.space.", with a "Try again" button. When the source limits requests, the note says when Gerfaut asks again, and has no button.
- Gerfaut asks a failing price source again after 1 minute, then waits longer each time, up to 30 minutes, and follows the wait the source names. It used to ask again one second later.
- The Bitcoin price chart of the Overview stays when it cannot be refreshed, with its age under it, such as "Updated 12 min ago".
- With many wallets, "Add a wallet" stays at the bottom of the wallet menu in the sidebar, under a list that scrolls. It used to be the last row of that list, out of sight past eleven or twelve wallets.
- With no wallet added yet, Overview in the sidebar can be clicked. It used to be greyed out, so once you had opened Settings, "Add a wallet" was the only way back to the first page.
- The AppImage keeps its own cache of GStreamer plugins, in Gerfaut's folder of the user's cache (`~/.cache/com.gerfautwallet.gerfaut` by default). It used to share the system's one, so after every start of Gerfaut, the other apps that play media through GStreamer scanned all their plugins again.
- With no network, a sync fails and says so at once. It used to stay on "Syncing…" until the system saw a network again, even for a node on the same machine.
- During the first sync of a wallet, the Overview says "Syncing…" and shows a dash in place of the balance and of the counts. It used to show a balance of zero, "Not synced yet.", "Last sync never" and "No transactions yet". The dash also shows beside the title of Transactions and UTXOs, and under the name of the wallet in the sidebar. The two lists say "Syncing…" as well, where they said "No transactions yet" and "No unspent outputs".
- In the dark theme, a radio button that was not selected showed as a dark disc with no ring in Settings › Network, and the "Received" arrow had lost its square background.
- At the smallest window width, the tabs of Settings wrap onto a second line. "Backup & sync" used to be cut at the edge and "About" was out of sight.
- In the dark theme, the grey text of address chips, fields and help lines is lighter and easier to read on their raised background.
- With no wallet, the sidebar no longer marks "Overview" as the current page.
- The "Next" button of the welcome tour stays where it is from one page to the next.
- Closing the QR scanner while the system still asks for camera access no longer leaves the camera on once access is granted.
- A scan that stops on a code with too many parts no longer leaves the aiming frame over a frozen picture.
- On the Broadcast page, when a status check fails after an earlier answer, the card now reads "Could not check" and shows the error, then the last answer with its time. It used to keep the earlier badge, such as "Confirmed", next to the error. A check that fails before any answer now shows "Could not check" too, and the card keeps it while the backend is asked again.
- A transaction sent just before "Start over" or a network change no longer brings its status card back on top of the next transaction. The transaction still goes out and is listed under "Past broadcasts".
- A file opened on the Broadcast page is no longer previewed when the network changes while it is still being read.
- A wallet's pages no longer say "Syncing…" while another wallet syncs. A sync the live watch starts now shows as syncing on its wallet's pages too.
- A wallet whose last sync failed still says so after a restart, instead of showing its last good sync until the next attempt.
- A transaction with an input whose final signature field is present but empty reads as not yet signed. It used to read as ready to broadcast, and no node would take it.
- A mining reward paid to a watched address counts as immature until its 100th confirmation, as it already did in a descriptor wallet.
- An Electrum server on an `.onion` address without TLS no longer carries the "in the clear" warning: Tor already encrypts the connection.
- In Settings › Network, a Tor proxy typed just before choosing a mode is the one the mode uses. The mode used to go with the proxy saved before.
- In a transaction's diagram, a box that folds several outputs is marked as yours only when every output in it is.
- Locking Gerfaut with Ctrl+L while it opens no longer shows "Opening vault…" again before the lock screen.
- The password field of a restore stays locked while the backup is being opened.

### Security

- A wallet descriptor is copied only while Gerfaut is unlocked. A copy that was waiting when the lock fell is dropped, and nothing reaches the clipboard.
- A backup file picked for a restore must be an ordinary file. A pipe or a device is refused at once, where reading it could hang the app.
- When Gerfaut cannot close the data folder to other accounts, the message names the folder without its full path, which holds the account name.
- An Esplora server on plain `http://`, other than a `.onion` one, now carries the same "in the clear" warning as an Electrum server without TLS: what Gerfaut asks it and what it answers travel unencrypted.
- Gerfaut no longer takes the height of a block on a server's word. The work of a block proves it was mined, not where it sits, so a server could serve real blocks at heights of its own and make a payment look deeper than it is. On mainnet, the height of every server tip, and of the block of every confirmation that no checkpoint vouches for, is now proven by the block's own coinbase.
- A wallet that a server fooled with heights too high is repaired by the next server whose latest block is recent. A server that is far behind, with an old latest block, is refused and changes nothing in the wallet.
- An Electrum certificate that has expired, is not valid yet or was issued for another host is refused with that reason. It used to read as a certificate nobody vouches for.
- The build compiles only a revision of gerfaut-core that its main branch has reached. GitHub serves any commit of a fork by its hash, so a pinned hash alone could point at code that was never merged.
- On Linux and macOS, the data folder is closed to other accounts before the vault is written there. It used to be closed just after the vault was opened.
- When Gerfaut cannot take a copied secret off the clipboard after its minute, it says so: "Could not clear the clipboard. Copy something else over it." It used to give up without a word.
- A file name suggested in a save dialog no longer carries the characters that reverse the order of what is shown, which could make a file read as `report.csv` and end in `.exe`.
- Removing a wallet now also drops what the window held for it: its page, its cached balances and transactions, the window's list of transactions sent from the Broadcast page, the state of its syncs, and on Linux its notifications, which are closed. On Windows and macOS, notifications already in the system's list stay there until you clear them.
- The built-in Tor client is arti 2.8.0, with its security fixes.

## [0.1.0] - 2026-10-21

The first release: Gerfaut for Linux, macOS and Windows, as a public beta.

Gerfaut watches bitcoin wallets it cannot spend from. There is no key generation, no seed handling and no signing anywhere in the code, and no Send button in the interface.

### Added

#### Watching a wallet

- Add a wallet from an output descriptor, an extended public key, a single address, a BSMS record or another wallet's export file. Paste it, open the file, or scan its QR code with the camera, including the animated ones a signing device shows. A long animated code reads as fast at its last frame as at its first.
- Before it stores anything, Gerfaut says what it recognized, with the script type, the first address and the network. When the input leaves the script type or the derivation open, you pick them on the same screen. Anything that holds a private key or a seed phrase is refused.
- Watch several wallets on mainnet, signet, testnet4 or regtest. Rename them, give them an icon, and drag them into the order you want.
- For each wallet: the balance, the transaction history, the detail of each transaction with its inputs and outputs, and the UTXOs in a table of their own.
- The Receive page shows the next unused address. "Next address" skips any address a payment already reached and stops 200 unused addresses ahead, and the gap limit warning counts the unused addresses since the last used one.
- Every wallet gets a Policy page: each spending path, primary paths first, the keys that can take it, and the time left on the paths that wait for a timelock. A path open now shows in green, and one that opens within 30 days in amber. Its Descriptor section shows and copies the whole wallet as one multipath descriptor, with `/<0;1>/*`.
- Export the history of a wallet as CSV, over a date range typed as `YYYY-MM-DD` and read as whole days in UTC.

#### Broadcasting a signed transaction

- Broadcast a transaction someone else signed: paste its hex, open the file a signing device wrote, or scan its QR code. The preview shows what the transaction does before anything goes out, and Gerfaut follows it until it confirms.
- The preview flags what needs checking. A missing signature reads "Not fully signed" and keeps the "Broadcast" button off; so does a transaction the network is sure to refuse, which reads "Will be refused". A coin no backend could confirm is marked in amber, and when its amount is only what the PSBT declares, the fee and the input total read "as the PSBT claims".
- A signature made with SIGHASH_NONE or SIGHASH_SINGLE gets a red warning, repeated in the confirmation dialog: whoever relays such a transaction before it confirms can send some or all of the money elsewhere.
- On a PSBT still missing signatures, the fee rate reads "≈ … once signed", the rate it pays once your signing device has signed it. A transaction already waiting in the mempool reads "Already in the mempool" and can go out again, which does no harm.

#### Talking to the chain

- Public servers by default, with no setup: "Automatic" tries every public Esplora instance in turn, or you pick one public Esplora or Electrum server by name. You can also connect your own node, over Esplora or Electrum.
- An Electrum server with a self-signed certificate shows its fingerprint, subject and expiry date. Gerfaut trusts it only once you accept it, and refuses any other certificate from that server afterwards.
- A `.onion` backend goes through Tor. Gerfaut uses the Tor already running on the computer when there is one, and starts its own built-in client, arti, otherwise. The first connection can take up to a minute and a half while it bootstraps. When a `.onion` server stays silent for 30 seconds, the built-in Tor opens a second route to it alongside the first one, and Gerfaut uses whichever answers.
- Gerfaut syncs when it opens and when you ask, and a rescan is a separate action. A sync downloads only what a wallet lacks, so a payment that Live notices costs a few kilobytes. Gerfaut reads a wallet in full when the vault opens and once a day. Past the last used address, a sync asks the server about as many unused addresses as the gap limit, and no more.
- A "This is my node" switch under the address of your own server, in Settings › Network. Turned on, it lets Live follow up to 20,000 addresses, against 2,000 otherwise. Leave it off for a server you do not run: it would refuse most of them and learn every one.
- With Live on and the Automatic backend, syncs, transaction previews and broadcasts go first to the operator Live talks to, Blockstream on mainnet, so a single operator sees your addresses. When Gerfaut opens, the first sync waits up to 20 seconds for Live to connect.
- A preview or a broadcast moves to another server only when one cannot be reached. When a node refuses a transaction, Gerfaut asks no other and shows the node's own words.
- A server that is down while another one answers goes to the end of the list for 5 minutes, then twice as long each time it fails again, up to an hour. When the server Live talks to sees no new block for 2 hours, Gerfaut compares it with another server of the same operator, and Live moves there if it lags 2 blocks or more.

#### Getting told when something moves

- Live alerts, off until you turn on "New transactions" in Settings › Notifications. Gerfaut then keeps one connection open to your backend and posts a system notification when a transaction reaches the mempool, incoming or outgoing, and again when it confirms.
- An Electrum server pushes changes within seconds, and a mempool instance pushes them for the addresses it agrees to follow. Gerfaut checks any other Esplora server once a minute, a few addresses at a time, and goes through every address in turn.
- Live runs for as long as Gerfaut is open, minimised and locked included, and the pages update at the same moment. A notification uses the same words as on Android: it names the wallet and the amount, and leaves the amount out while amounts are hidden. While Gerfaut is locked, it names no wallet and no amount.
- Each transaction is announced once when it appears and once when it confirms, across restarts, whether Live or a sync saw it first. A fee bump brings no new notification. Past 3 transactions in one wallet at once, one line counts the rest, and notifications stop at 20 a minute.
- On Linux and Windows, when a pending payment confirms or is no longer coming while Gerfaut is still open, the new notification replaces the pending one. On macOS, both stay side by side in the notification center.
- When an incoming payment leaves the mempool and nothing pays you in its place, Gerfaut says so: "A pending payment of 0.00150000 BTC is no longer coming".
- Settings › Notifications shows where Live stands, such as "Connected · Electrum · host" or "Polling every minute · host", and what the open connection tells the server. A "Send a test notification" button checks that the system shows them.
- When Live cannot follow every address, Settings › Notifications says how many addresses of how many wallets wait for the next sync, and how to lift the limit. Each wallet shows "Live", "Partly live" or "At next sync" in Settings › Wallets and on its Overview, and "Always watch live first", under Settings › Wallets › Advanced, picks the wallets Live follows first.
- When a server takes only part of your addresses, Live asks it again for all of them a day later, or an hour later when it took none. On your own node, when the server itself refuses addresses, the note names the server setting that lets it follow more.

#### Keeping it yours

- Export every wallet into a backup sealed with a password of your own, as a file or as an animated QR code. The same backup restores on Android or on another computer. It holds descriptors and addresses, never a private key, and the page where you pick the password warns that a copied file can be guessed offline.
- A backup can also carry your backend choice, accepted certificates and gap limit. Restoring one shows what it will put in place before anything changes, and never replaces a certificate you already accepted. A wallet whose keys belong to another network says which one. A wrong password, a file that is not a Gerfaut backup and a backup written by a newer Gerfaut each get their own sentence, so Gerfaut never blames a password that was right. A wallet Gerfaut cannot watch stays on the restore list, unticked, with the reason, and the confirmation names it once the others are restored.
- Fiat value beside the balance, in the currency you pick, from mempool.space, the default, or CoinGecko. With CoinGecko, "Powered by CoinGecko" shows once on each screen that uses its prices. No price source hears from Gerfaut until you turn "Fiat value" on. A wallet on signet, testnet4 or regtest shows 0 in your currency, since test coins are worth nothing.
- Amounts in BTC or in sats, and a light, dark or system theme.
- A check for a newer version, from a button in Settings › About and on its own at most once a day while Gerfaut is unlocked, the first time a day after Gerfaut first opened. It asks GitHub for the latest release, with no identifier attached, and never announces a pre-release. When a newer one is out, a strip above the page says so, and a switch in Settings › About turns the automatic check off.
- Settings › About marks a 0.x version as a beta and has a "Report a problem" button that opens the issues of this repository. The first page of the welcome tour says that Gerfaut is in public beta.
- Opening Gerfaut while it already runs brings its window to the front. When the vault cannot open at startup, the window says why and offers "Try again", and two copies of Gerfaut never open the same vault.
- The arrow keys move through choice groups, Enter submits the app lock dialogs, and screen readers announce form errors.

### Security

- The wallet list is stored encrypted, under a key that the operating system's credential store keeps: the Secret Service on Linux, the macOS Keychain or the Windows Credential Manager.
- A server cannot make up a confirmation. Gerfaut checks that the transaction is in the block the server names and, on mainnet, that the block carries the work the network asked for. Over Electrum, a confirmation in an older block must also link to the checkpoints built into Gerfaut. When no other server answers in place of one whose proof does not hold, the sync says that a server sent a false proof, whether you started it, it covered every wallet or Live started it. Over Esplora, a confirmation from before March 2014 must also link to the checkpoints, and every block height a server gives must carry the work of its block. A server cannot take a confirmation away either: to replace a block that holds one, it must send the headers of its new chain, each linked to the one before and, on mainnet, carrying the work of its height.
- Lock Gerfaut with a PIN or a password. While it is locked, the vault refuses every command the lock screen does not need, the window holds no descriptor and no balance, and Gerfaut opens no file dialog.
- When one of your backends is a `.onion` address, the price and the update check go through Tor too, and Gerfaut sends neither when Tor is out of reach. The automatic check never starts Tor for itself. It uses the Tor already running on the computer, or the one a sync or Live started, and when there is none, the day does not count and it asks again at the next unlock or within the hour. An Electrum host that hides a port is refused, so an onion name never reaches the system resolver.
- The built-in Tor client is arti 2.7.0, with its security fixes. A relay can no longer fill memory through half-closed streams, and a directory mirror can no longer do it through the consensus it sends, or stall Tor by holding back its answer.
- Copying a descriptor keeps it out of the clipboard managers that honour its flag on Linux and macOS, and out of the clipboard history and the cloud clipboard on Windows. Gerfaut clears it from the clipboard after a minute, unless you copied something else since. When it cannot, the toast says so and asks you to clear the clipboard yourself.
- The window calls only Gerfaut's own commands, never shows a page other than Gerfaut's own, and opens only the addresses Gerfaut links to: the block explorer, the releases page and the issues page.
- Gerfaut refuses, before reading it, a file far too large to be a wallet or a transaction. It also refuses an animated QR code that announces more than 5,000 parts, and a sync that reports a transaction worth more than 21 million bitcoin.
- The Broadcast preview checks each previous transaction it fetches against its txid, adds up amounts with overflow checks, and flags a time lock only when an input's sequence enables it.
- On macOS, a second launch finds the first one through a socket in your own temporary folder, not in the `/tmp` folder that every account on the Mac shares.
- Every release carries a `SHA256SUMS` manifest signed with minisign, and [README.md](README.md) gives the key and the commands to check it. The workflow that builds a release pins every action and packaging tool by hash, and every job runs with a read-only token except the last one, which only drafts the release.
