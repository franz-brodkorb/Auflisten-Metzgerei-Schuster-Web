# Kistenfinder website

Static, mobile-first lookup page for one currently published daily project. The WPF application replaces the `gh-pages` branch on each publication; it does not append another project's names. The page hides expired data after 30 hours, and a scheduled workflow clears the branch at its next five-minute run.

The site has `noindex` metadata and a restrictive `robots.txt`, but GitHub Pages is public: anyone with its URL can view current data. Overwriting a branch and clearing it does not guarantee deletion of cached copies or GitHub-retained data. Publish only after confirming that the current project may be shared by link.

Set the repository's GitHub Pages source to **GitHub Actions** once. The publisher uses the user's installed Git Credential Manager; no access token is stored in this app or repository.

Each published `gh-pages` branch also contains the small deployment workflow needed to deploy that replacement branch. The workflow uploads only the site's public files, not its `.github` directory.
