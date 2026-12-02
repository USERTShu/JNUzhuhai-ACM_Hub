# JNU珠海ACM基地

暨南大学珠海校区 ACM 团队的训练与资源站点。

## 本地运行

macOS、Windows 和 Linux 使用相同的命令。安装 Node.js 22.13 或更新版本后，在项目目录中运行：

```sh
npm start
```

每次实际启动时，在终端为后台账号 `jnu` 设置 6 至 18 位的本次登录密码。

服务在后台运行。打开 <http://localhost:3000> 访问站点。关闭时运行：

```sh
npm stop
```

重复启动或关闭不会影响其他进程。端口已占用时，可以用 `npm start -- --port 3001` 改用 3001，关闭仍然用 `npm stop`。应用无需安装 npm 依赖。

macOS 和 Linux 也可使用 `./start.sh` 和 `./stop.sh`。若 Windows PowerShell 阻止执行 npm 脚本，可使用 `npm.cmd start` 和 `npm.cmd stop`。

从旧版升级时，先使用旧版的 `./stop.sh` 关闭正在运行的服务。
