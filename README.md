# ExOPITWALL

An open-source sim racing companion application. The current V5 development build is free to use.

ExOPITWALL is being developed to bring essential sim racing tools together in one accessible platform for console and PC drivers.

## Current Features

- Personal Bests tracking
- ACC Setup Viewer
- ZIP and JSON setup file support
- 54 ACC vehicle definitions
- Temporary browser-based setup processing
- Personal Bests filtering and search
- Responsive desktop and mobile interface

## Development Status

Currently in V5 development.

The application is under active development.
Setup conversion accuracy is still being tested.
Community feedback and bug reports are welcome.

## Development Roadmap

### Phase 1 - Core Features

- [x] Application dashboard
- [x] Personal Bests tracking
- [x] ACC Setup Viewer
- [x] ZIP and JSON setup support
- [x] Desktop and mobile layouts
- [ ] Public beta testing
- [ ] Full ACC setup conversion verification

### Phase 2 - Driver Tools

- [ ] Driver Journal
- [ ] Performance analysis
- [ ] Race strategy calculator
- [ ] Fuel and pit stop planning
- [ ] Hardware settings and profiles

### Phase 3 - Community Features

- [ ] Driver accounts
- [ ] Cloud synchronisation
- [ ] Driver comparisons
- [ ] Community leaderboards
- [ ] Team Hub

### Phase 4 - Expansion

- [ ] Expanded simulator support
- [ ] Advanced performance analysis
- [ ] Additional community-requested features

The roadmap is subject to change based on development progress and community feedback.

Setup Garage will remain free to use on the official hosted service.

## Run Locally

Install dependencies:

    npm install

Start the development server:

    npm run dev

## Open Source and Hosted Services

The current development build is free. We plan to offer optional paid hosted services in the future to support maintenance and running costs. Setup Garage will remain free on the official hosted service.

ExOPITWALL remains licensed under GNU GPL v3. Charging for hosted services does not limit recipients' GPL rights to use, modify or redistribute the code. No subscription is required to access the corresponding GPL source. These plans do not introduce billing or change current access.

Before a release, publish the complete corresponding source for the deployed client, including build files, dependency information and licence notices. Set the public Vite build variable `VITE_SOURCE_REVISION` to that exact published 40-character Git commit. Verify the resulting source and licence links without signing in. Never put secrets in Vite variables.

Commercial launch is subject to outstanding third-party data, asset, hosting and legal checks. See [commercial release checklist](COMMERCIAL-RELEASE.md).

## Credits

The ACC setup conversion engine is adapted from Race Element.

https://github.com/RiddleTime/Race-Element

Original source code, third-party licences and converter documentation are included in the repository.

## Licence

GNU General Public License v3.0.

## Disclaimer

ExOPITWALL is an independent community project and is not officially affiliated with any simulator developer or publisher.