module.exports = {
    apps: [{
        name: 'SVDown',           // O mesmo nome que você já usa
        script: 'tsx',            // O comando a ser executado
        args: 'src/app.ts',       // Os argumentos para o script
        exec_mode: 'cluster',     // Modo cluster
        instances: 'max',         // Máximo de instâncias
        watch: false,             // Desabilitar em produção para performance
        env_production: {
            NODE_ENV: 'production'
        }
    }]
};