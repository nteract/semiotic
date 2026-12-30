# Semiotic 4 private review

Unzip the whole kit on the facilitator’s computer. Use Node 22.23.2. Record the revision from facilitator/BUILD.txt. Keep all notes outside the served folders. Give readers only the page address. Give dashboard authors only a fresh copy of the author folder. The facilitator’s guide contains the answer key.

## Before anyone joins

1. From this folder run `node preview.mjs reader`. Open the printed address and check that **Regional dashboard** loads. Stop each server with Ctrl+C before starting another. If port 4173 is occupied, stop the old preview first.
2. For a physical phone on the same trusted network use `node preview.mjs reader --lan` and replace 127.0.0.1 in the printed address with this computer’s LAN IP. This exposes the chosen site on all IPv4 interfaces until you stop it. Never serve this whole kit. Do not forward the port or use a public network.
3. Open facilitator/REGIONAL-SESSION.md privately. Double-click facilitator/regional-session.html on the observer computer. Use a fresh sheet for each pass. Ask permission, use an anonymous code and enter the build and device details. Keep the first response, actual words heard and observed barriers. Save downloads in a private notes folder under facilitator. Keep rehearsals separate from participant evidence.
4. Check that a second computer can install the author starter using author/README.md. Keep private preview archives together. Published dependencies require npm registry access on first install. A dashboard author does not need native binaries.

## Sessions

- For touch, speech and later recall use the reader address. Start with the unassisted prompts in the facilitator guide. Ask the return question before reopening the page.
- For device memory run `node preview.mjs profile --lan` and open /profile.html separately. A platform profiler is required to record memory.
- For dashboard authors follow author/README.md. Keep any help and missing steps in the author pass.
- After the primary session try `node preview.mjs vue`, `node preview.mjs angular`, `node preview.mjs svelte` or `node preview.mjs web-components`. Use the corresponding deliveries pass. For a notebook author give them only the shipment folder and the matching native download. In the Semiotic 4 native downloads workflow find this same revision and choose semiotic4-native-ubuntu-24.04 or semiotic4-native-macos-15 for a compatible platform. Follow shipment/README.md. These extra exercises are experimental.

## After each session

Check that the JSON opens and belongs to the correct build and pass. From facilitator run `node summarize-regional.mjs notes/regional-*.json` in a shell that expands wildcards or list the files explicitly. Check the counts and review the notes privately. Reproduce any failure with the same build before reporting it. Do not send participant notes or publish the private packages.
