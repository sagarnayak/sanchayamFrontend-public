# Sanchayam Frontend

React + Vite frontend for the Sanchayam multi-asset portfolio tracker.

**Backend repo:** [github.com/sagarnayak/sanchayamBackend-public](https://github.com/sagarnayak/sanchayamBackend-public)

**Blog series:** [How Sanchayam was built](https://blog.hardcodeconsulting.tech/post/sanchayam-intro/) - 10 posts covering the asset schema, auth, FX service, price feed, FIFO P&L, XIRR, snapshots, corporate actions, and deployment.

---

## Stack

- React + TypeScript + Vite
- Axios (API client with JWT refresh interceptor)
- GitHub Actions for deployment to S3 + CloudFront (manual trigger)

---

## Setup

```bash
git clone https://github.com/sagarnayak/sanchayamFrontend-public.git
cd sanchayamFrontend-public
npm install
```

Copy the example env file:

```bash
cp .env.example .env
```

Set `VITE_API_URL` to your backend URL, then start the dev server:

```bash
npm run dev
```

---

## Deployment

The included GitHub Actions workflow (`deploy.yml`) deploys to S3 and invalidates CloudFront. It is set to manual trigger (`workflow_dispatch`). To use it, add the following secrets to your repository:

| Secret | Description |
|---|---|
| `VITE_API_URL` | Your backend API URL |
| `S3_BUCKET` | S3 bucket name for the frontend |
| `AWS_ACCESS_KEY_ID` | AWS access key with S3 and CloudFront permissions |
| `AWS_SECRET_ACCESS_KEY` | AWS secret key |
| `CLOUDFRONT_DISTRIBUTION_ID` | CloudFront distribution ID |

---

## License

MIT
